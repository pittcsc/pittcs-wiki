import socket
import unittest
from time import monotonic
from unittest.mock import patch

from public_http import connect, http_result, is_public

TEST_ADDRESS = "192.0.2.10"


def ipv4(address):
    return (socket.AF_INET, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", (address, 80))


class PublicHTTPTests(unittest.TestCase):
    def test_only_definitive_origin_errors_are_broken_links(self):
        url = "https://public.example/path"
        for status, expected in [
            (200, "ok"),
            (404, "broken-link"),
            (410, "broken-link"),
            (403, "unchecked"),
            (503, "unchecked"),
        ]:
            with self.subTest(status=status), patch(
                "public_http.request", return_value=(status, None, "")
            ):
                self.assertEqual(http_result(url, 1)[0], expected)
        with patch(
            "public_http.request",
            return_value=(404, None, "proxy.example; error=http_request_denied"),
        ):
            self.assertEqual(http_result(url, 1)[0], "unchecked")
        with patch("public_http.request", side_effect=socket.gaierror("DNS failed")):
            self.assertEqual(http_result(url, 1)[0], "unchecked")

    def test_nonpublic_dns_answers_are_rejected_before_opening_a_socket(self):
        for address in ("10.0.0.5", "127.0.0.1", "169.254.1.10", "224.0.0.1"):
            with (
                self.subTest(address=address),
                patch(
                    "public_http.socket.getaddrinfo",
                    return_value=[ipv4(address)],
                ),
                patch("public_http.socket.socket") as make_socket,
            ):
                outcome, message = http_result("http://public.example/path", 1)
                self.assertEqual(outcome, "unchecked")
                self.assertIn("public IP addresses", message)
                make_socket.assert_not_called()

    def test_mapped_nonpublic_ipv6_address_is_rejected(self):
        answer = (
            socket.AF_INET6, socket.SOCK_STREAM, socket.IPPROTO_TCP, "",
            ("::ffff:127.0.0.1", 80, 0, 0),
        )
        with (
            patch("public_http.socket.getaddrinfo", return_value=[answer]),
            patch("public_http.socket.socket") as make_socket,
        ):
            self.assertEqual(http_result("http://public.example/path", 1)[0], "unchecked")
            make_socket.assert_not_called()

    def test_connection_uses_the_validated_address(self):
        with (
            patch("public_http.is_public", return_value=True) as validate,
            patch("public_http.socket.getaddrinfo", return_value=[ipv4(TEST_ADDRESS)]) as resolve,
            patch("public_http.socket.socket") as make_socket,
        ):
            self.assertIs(connect("public.example", 80, monotonic() + 1), make_socket.return_value)
            resolve.assert_called_once_with("public.example", 80, type=socket.SOCK_STREAM)
            validate.assert_called_once_with(TEST_ADDRESS)
            make_socket.return_value.connect.assert_called_once_with((TEST_ADDRESS, 80))

    def test_https_keeps_the_hostname_for_certificate_validation(self):
        with (
            patch("public_http.connect") as connect_socket,
            patch("public_http.TLS") as tls,
            patch("public_http.HTTPSConnection") as make_connection,
        ):
            connection = make_connection.return_value
            response = connection.getresponse.return_value.__enter__.return_value
            response.status = 200
            response.getheader.side_effect = [None, ""]
            self.assertEqual(http_result("https://public.example/path", 1)[0], "ok")
            self.assertEqual(connect_socket.call_args.args[:2], ("public.example", 443))
            tls.wrap_socket.assert_called_once_with(
                connect_socket.return_value, server_hostname="public.example"
            )
            self.assertIs(connection.sock, tls.wrap_socket.return_value)

    def test_redirect_is_checked_before_making_its_connection(self):
        with (
            # Allow the documentation address used for the simulated first hop.
            patch("public_http.is_public", side_effect=lambda ip: ip == TEST_ADDRESS or is_public(ip)),
            patch("public_http.socket.getaddrinfo", side_effect=[
                [ipv4(TEST_ADDRESS)], [ipv4("10.0.0.5")],
            ]) as resolve,
            patch("public_http.socket.socket") as make_socket,
            patch("public_http.HTTPConnection") as make_connection,
        ):
            response = make_connection.return_value.getresponse.return_value.__enter__.return_value
            response.status = 302
            response.getheader.side_effect = ["http://target.example/path", ""]
            self.assertEqual(http_result("http://public.example/path", 1)[0], "unchecked")
            self.assertEqual(resolve.call_count, 2)
            make_socket.assert_called_once()


if __name__ == "__main__":
    unittest.main()
