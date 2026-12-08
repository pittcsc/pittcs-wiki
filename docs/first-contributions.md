# First contributions

The Wiki board displays starter examples and checks issue status against GitHub when a reader opens the page.
The example contact is illustrative. Confirmed nominations stay visible if GitHub status is unavailable. Check the linked issue for its current status before starting work.

## Add a nomination

1. Find an open issue in the [Wiki](https://github.com/pittcsc/pittcs-wiki/issues)
   or [PittAPI](https://github.com/pittcsc/PittAPI/issues).
2. Confirm that a maintainer wants a new contributor to take the issue and that
   the named contact agrees to help. Record that in a public issue comment or
   discussion.
3. Add one entry to [the nominations file](../data/first-contribution-nominations.json)
   in a Wiki pull request. Include the repository (`pittcs-wiki` or `PittAPI`),
   GitHub issue number, title, expected result, setup instructions, contact's
   GitHub username without an at sign, and public nomination URL.

```json
{
  "repository": "pittcs-wiki",
  "number": 123,
  "title": "Make a concrete improvement",
  "expectedResult": "Describe what the contributor can verify.",
  "setup": "Give the commands and files the contributor needs to start.",
  "contact": "github-username",
  "nominationUrl": "https://github.com/pittcsc/pittcs-wiki/issues/123"
}
```

Keep one nomination per issue. A closed issue drops off the published list after
the next status check.
