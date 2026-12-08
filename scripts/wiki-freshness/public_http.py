"""Check public links using the same validated address for DNS and connection."""

import socket
import ssl
from http.client import HTTPConnection, HTTPException, HTTPSConnection
from ipaddress import IPv6Address, ip_address
from time import monotonic
from urllib.parse import quote, urljoin, urlsplit

REDIRECTS = {301, 302, 303, 307, 308}
TLS = ssl.create_default_context()
TLS.set_alpn_protocols(["http/1.1"])


def is_public(address: str) -> bool:
    ip = ip_address(address)
    if isinstance(ip, IPv6Address):
        if ip.is_site_local or ip.sixtofour or ip.teredo:
            return False
        ip = ip.ipv4_mapped or ip
    return ip.is_global and not ip.is_multicast and not ip.is_reserved


def time_left(deadline: float) -> float:
    remaining = deadline - monotonic()
    if remaining <= 0:
        raise TimeoutError("Link check timed out.")
    return remaining


def connect(host: str, port: int, deadline: float) -> socket.socket:
    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not addresses or any(not is_public(address[0]) for *_, address in addresses):
        raise ValueError("Destination did not resolve exclusively to public IP addresses.")

    last_error = None
    for family, kind, protocol, _, address in addresses:
        timeout = time_left(deadline)
        sock = socket.socket(family, kind, protocol)
        try:
            sock.settimeout(timeout)
            # Connect to the vetted numeric address without resolving the hostname again.
            sock.connect(address)
        except OSError as error:
            sock.close()
            last_error = error
        else:
            return sock
    raise last_error or OSError("No public address could be reached.")


def request(url: str, deadline: float) -> tuple[int, str | None, str]:
    parsed = urlsplit(url)
    if (
        parsed.scheme not in {"http", "https"}
        or not parsed.hostname
        or parsed.username is not None
        or "%" in parsed.hostname
    ):
        raise ValueError("Destination must be a public HTTP or HTTPS URL without credentials.")
    host = parsed.hostname.rstrip(".").encode("idna").decode("ascii")
    port = parsed.port
    if port == 0 or not host:
        raise ValueError("Destination has an invalid host or port.")
    secure = parsed.scheme == "https"
    if port is None:
        port = 443 if secure else 80

    target = parsed.path or "/"
    if parsed.query:
        target += "?" + parsed.query
    target = quote(target, safe="/?%=&:;+,$@!~*'()[]")

    timeout = time_left(deadline)
    if secure:
        connection = HTTPSConnection(host, port, timeout=timeout, context=TLS)
    else:
        connection = HTTPConnection(host, port, timeout=timeout)
    try:
        connection.sock = connect(host, port, deadline)
        connection.sock.settimeout(time_left(deadline))
        if secure:
            # Preserve the original host for certificate validation and SNI.
            connection.sock = TLS.wrap_socket(connection.sock, server_hostname=host)
        connection.request(
            "GET", target, headers={"User-Agent": "Pitt-CS-Wiki-Freshness/1.0"}
        )
        with connection.getresponse() as response:
            return (
                response.status,
                response.getheader("Location"),
                response.getheader("Proxy-Status", ""),
            )
    finally:
        connection.close()


def http_result(url: str, timeout: float) -> tuple[str, str]:
    deadline = monotonic() + timeout
    try:
        for _ in range(11):
            status, location, proxy_status = request(url, deadline)
            if status in REDIRECTS and location:
                url = urljoin(url, location)
                continue
            if "error=" in proxy_status:
                return "unchecked", f"HTTP {status} from a proxy"
            if 200 <= status < 300:
                return "ok", ""
            if status in {404, 410}:
                return "broken-link", f"HTTP {status} from {url}"
            return "unchecked", f"HTTP {status}"
    except (OSError, ValueError, HTTPException) as error:
        return "unchecked", str(error)
    return "unchecked", "Too many redirects."
