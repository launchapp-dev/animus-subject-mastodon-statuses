# animus-subject-mastodon-statuses

Mastodon public statuses subject backend plugin for Animus.

## Install

```sh
animus plugin install launchapp-dev/animus-subject-mastodon-statuses --signature-policy strict
```

## Configuration

No configuration is required for the default `#opensource` tag timeline on
`mastodon.social`.

Optional:

```sh
export MASTODON_INSTANCE_URL=https://mastodon.social
export MASTODON_TIMELINE=tag
export MASTODON_HASHTAG=opensource
export MASTODON_LOCAL=false
export MASTODON_REMOTE=false
export MASTODON_ONLY_MEDIA=false
export MASTODON_ACCESS_TOKEN=your-token
export MASTODON_QUERY=openproject
export MASTODON_LIMIT=40
```

`MASTODON_TIMELINE` can be `tag` or `public`.

## Subject Kind

`mastodon.status`

Subjects map Mastodon statuses into Animus with account, visibility, language,
hashtag, engagement counts, media attachments, application, canonical URL, and
raw status metadata.
