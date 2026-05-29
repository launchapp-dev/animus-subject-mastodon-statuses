import { describe, expect, it } from "vitest";
import {
  labelsFromStatus,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  parseStatusSubjectId,
  priorityFromStatus,
  statusEndpoint,
  statusFromStatus,
  statusId,
  statusSubjectId,
  stripHtml,
  subjectFromStatus,
  timelinePath,
  toIso,
} from "./index";

const config = {
  instanceUrl: "https://mastodon.social",
  timeline: "tag" as const,
  hashtag: "opensource",
  limit: 40,
};

const status = {
  id: "116658261069472521",
  uri: "https://fosstodon.org/users/openproject/statuses/116658261069472521",
  url: "https://fosstodon.org/@openproject/116658261069472521",
  created_at: "2026-05-29T14:09:55.000Z",
  content: "<p>Join OpenProject at the Nextcloud Summit 2026</p>",
  reblogs_count: 4,
  favourites_count: 10,
  replies_count: 1,
  visibility: "public" as const,
  sensitive: false,
  language: "en",
  tags: [{ name: "opensource", url: "https://mastodon.social/tags/opensource" }],
  account: { id: "1", username: "openproject", acct: "openproject@fosstodon.org", display_name: "OpenProject", url: "https://fosstodon.org/@openproject" },
};

describe("Mastodon status helpers", () => {
  it("builds paths and encoded ids", () => {
    expect(timelinePath(config)).toBe("/api/v1/timelines/tag/opensource");
    expect(timelinePath({ ...config, timeline: "public" })).toBe("/api/v1/timelines/public");
    expect(statusEndpoint(status.id)).toBe("/api/v1/statuses/116658261069472521");
    const id = statusSubjectId(config.instanceUrl, status.id);
    expect(parseStatusSubjectId(id)).toEqual({ instanceUrl: config.instanceUrl, statusId: status.id });
  });

  it("maps statuses to subjects", () => {
    const subject = subjectFromStatus(config, status);
    expect(subject.id).toBe("mastodon.status:https%3A%2F%2Fmastodon.social:116658261069472521");
    expect(subject.kind).toBe("mastodon.status");
    expect(subject.title).toBe("Join OpenProject at the Nextcloud Summit 2026");
    expect(subject.status).toBe("done");
    expect(subject.native_status).toBe("public");
    expect(subject.assignee).toBe("openproject@fosstodon.org");
    expect(subject.custom?.status_id).toBe(status.id);
  });

  it("maps native status and priority", () => {
    expect(statusId(status)).toBe(status.id);
    expect(nativeStatus(status)).toBe("public");
    expect(nativeStatus({ ...status, sensitive: true })).toBe("sensitive");
    expect(statusFromStatus(status)).toBe("done");
    expect(priorityFromStatus(status)).toBe(3);
    expect(priorityFromStatus({ ...status, favourites_count: 501 })).toBe(0);
  });

  it("extracts labels and text", () => {
    expect(stripHtml("<p>Hello &amp; <strong>world</strong></p>")).toBe("Hello & world");
    expect(labelsFromStatus(config, status)).toEqual(["mastodon", "tag", "public", "mastodon.social", "hashtag:opensource", "account:openproject@fosstodon.org", "lang:en", "tag:opensource"]);
  });

  it("filters by query and list params", () => {
    expect(matchesConfiguredFilters(config, status)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "nextcloud" }, status)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "does-not-match" }, status)).toBe(false);
    expect(matchesFilters(config, status, { status: ["done"] })).toBe(true);
    expect(matchesFilters(config, status, { labels_all: ["mastodon", "tag:opensource"] })).toBe(true);
  });

  it("normalizes timestamps", () => {
    expect(toIso("2026-05-29T14:09:55.000Z")).toBe("2026-05-29T14:09:55.000Z");
    expect(toIso(undefined)).toBeUndefined();
  });
});
