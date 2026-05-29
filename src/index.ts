import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-mastodon-statuses";
const VERSION = "0.1.0";
const SUBJECT_KIND = "mastodon.status";
const DEFAULT_INSTANCE_URL = "https://mastodon.social";

type MastodonTimeline = "tag" | "public";

interface Config {
  instanceUrl: string;
  timeline: MastodonTimeline;
  hashtag: string;
  local?: boolean;
  remote?: boolean;
  onlyMedia?: boolean;
  accessToken?: string;
  query?: string;
  limit: number;
}

interface MastodonAccount {
  id?: string;
  username?: string;
  acct?: string;
  display_name?: string;
  url?: string;
  note?: string;
  bot?: boolean;
  followers_count?: number;
  following_count?: number;
  statuses_count?: number;
}

interface MastodonTag {
  name?: string;
  url?: string;
}

interface MastodonMediaAttachment {
  id?: string;
  type?: string;
  url?: string;
  preview_url?: string;
  description?: string | null;
}

interface MastodonStatus {
  id?: string;
  uri?: string;
  url?: string | null;
  account?: MastodonAccount;
  content?: string;
  created_at?: string;
  edited_at?: string | null;
  reblogs_count?: number;
  favourites_count?: number;
  replies_count?: number;
  visibility?: "public" | "unlisted" | "private" | "direct";
  sensitive?: boolean;
  spoiler_text?: string;
  language?: string | null;
  tags?: MastodonTag[];
  media_attachments?: MastodonMediaAttachment[];
  application?: { name?: string; website?: string | null };
  reblog?: MastodonStatus | null;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function readBool(raw: string | undefined): boolean | undefined {
  if (!raw) return undefined;
  const value = raw.toLowerCase();
  if (["1", "true", "yes", "on"].includes(value)) return true;
  if (["0", "false", "no", "off"].includes(value)) return false;
  return undefined;
}

function readTimeline(raw: string | undefined): MastodonTimeline {
  const value = (raw ?? "tag").toLowerCase();
  if (value === "tag" || value === "public") return value;
  throw new Error(`MASTODON_TIMELINE must be tag or public; got ${raw}`);
}

function readConfig(): Config {
  return {
    instanceUrl: normalizeBaseUrl(optionalEnv("MASTODON_INSTANCE_URL"), DEFAULT_INSTANCE_URL),
    timeline: readTimeline(optionalEnv("MASTODON_TIMELINE")),
    hashtag: optionalEnv("MASTODON_HASHTAG") ?? "opensource",
    local: readBool(optionalEnv("MASTODON_LOCAL")),
    remote: readBool(optionalEnv("MASTODON_REMOTE")),
    onlyMedia: readBool(optionalEnv("MASTODON_ONLY_MEDIA")),
    accessToken: optionalEnv("MASTODON_ACCESS_TOKEN"),
    query: optionalEnv("MASTODON_QUERY"),
    limit: readPositiveInt(optionalEnv("MASTODON_LIMIT"), 40, 40),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function timelinePath(config: Config): string {
  if (config.timeline === "public") return "/api/v1/timelines/public";
  return `/api/v1/timelines/tag/${encodeURIComponent(config.hashtag.replace(/^#/, ""))}`;
}

function statusEndpoint(id: string): string {
  return `/api/v1/statuses/${encodeURIComponent(id)}`;
}

function statusSubjectId(instanceUrl: string, id: string): string {
  return `${SUBJECT_KIND}:${encodePart(instanceUrl)}:${encodePart(id)}`;
}

function parseStatusSubjectId(id: string): { instanceUrl: string; statusId: string } {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const [instanceUrl, statusId, ...extra] = raw.split(":");
  if (!instanceUrl || !statusId || extra.length > 0) {
    throw new Error(`expected id '${SUBJECT_KIND}:<instance-url>:<status-id>', got '${id}'`);
  }
  return { instanceUrl: decodePart(instanceUrl), statusId: decodePart(statusId) };
}

function statusId(status: MastodonStatus): string {
  return status.id ?? "unknown";
}

function toIso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? new Date(millis).toISOString() : undefined;
}

function stripHtml(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const text = value
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCharCode(Number.parseInt(code, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => String.fromCharCode(Number.parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
  return text || undefined;
}

function nativeStatus(status: MastodonStatus): string {
  if (status.sensitive) return "sensitive";
  return status.visibility ?? "unknown";
}

function statusFromStatus(_status: MastodonStatus): SubjectStatus {
  return "done";
}

function priorityFromStatus(status: MastodonStatus): number {
  const score = (status.reblogs_count ?? 0) * 3 + (status.favourites_count ?? 0) + (status.replies_count ?? 0) * 2;
  if (score >= 500) return 0;
  if (score >= 100) return 1;
  if (score >= 25) return 2;
  return 3;
}

function labelsFromStatus(config: Config, status: MastodonStatus): string[] {
  const labels = new Set<string>(["mastodon", config.timeline, nativeStatus(status), new URL(config.instanceUrl).hostname]);
  if (config.timeline === "tag") labels.add(`hashtag:${config.hashtag.replace(/^#/, "")}`);
  if (status.account?.acct) labels.add(`account:${status.account.acct}`);
  if (status.language) labels.add(`lang:${status.language}`);
  for (const tag of status.tags ?? []) {
    if (tag.name) labels.add(`tag:${tag.name}`);
  }
  return [...labels];
}

function subjectFromStatus(config: Config, status: MastodonStatus, fetchedAt = new Date().toISOString()): Subject {
  const id = statusId(status);
  const createdAt = toIso(status.created_at) ?? fetchedAt;
  const updatedAt = toIso(status.edited_at) ?? createdAt;
  const content = stripHtml(status.spoiler_text || status.content);
  return {
    id: statusSubjectId(config.instanceUrl, id),
    kind: SUBJECT_KIND,
    title: content?.slice(0, 120) ?? `Mastodon status ${id}`,
    description: stripHtml(status.content) ?? `Mastodon status from ${status.account?.acct ?? "unknown"}`,
    status: statusFromStatus(status),
    created_at: createdAt,
    updated_at: updatedAt,
    labels: labelsFromStatus(config, status),
    assignee: status.account?.acct,
    url: status.url ?? status.uri,
    native_status: nativeStatus(status),
    priority: priorityFromStatus(status),
    custom: {
      instance_url: config.instanceUrl,
      timeline: config.timeline,
      hashtag: config.timeline === "tag" ? config.hashtag.replace(/^#/, "") : undefined,
      status_id: id,
      uri: status.uri,
      account: status.account,
      reblogs_count: status.reblogs_count,
      favourites_count: status.favourites_count,
      replies_count: status.replies_count,
      visibility: status.visibility,
      sensitive: status.sensitive,
      spoiler_text: status.spoiler_text,
      language: status.language,
      tags: status.tags,
      media_attachments: status.media_attachments,
      application: status.application,
      raw: status,
    },
  };
}

function matchesConfiguredFilters(config: Config, status: MastodonStatus): boolean {
  if (!config.query) return true;
  const needle = config.query.toLowerCase();
  const haystack = [
    config.instanceUrl,
    config.timeline,
    config.hashtag,
    status.id,
    status.uri,
    status.url,
    status.account?.acct,
    status.account?.display_name,
    stripHtml(status.content),
    status.spoiler_text,
    status.visibility,
    status.language,
    ...(status.tags ?? []).map((tag) => tag.name),
  ].join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, status: MastodonStatus, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, status)) return false;
  const subject = subjectFromStatus(config, status);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((label) => labels.has(label))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((label) => labels.has(label))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class MastodonStatusesClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.instanceUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME})`,
    };
    if (this.config.accessToken) headers.Authorization = `Bearer ${this.config.accessToken}`;
    const response = await fetch(url, { headers });
    const text = await response.text();
    if (!response.ok) throw new Error(`Mastodon API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<MastodonStatus[]> {
    return this.requestJson<MastodonStatus[]>(timelinePath(this.config), {
      limit: this.config.limit,
      local: this.config.local,
      remote: this.config.remote,
      only_media: this.config.onlyMedia,
    });
  }

  async get(id: string): Promise<MastodonStatus> {
    return this.requestJson<MastodonStatus>(statusEndpoint(id));
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: MastodonStatusesClient; config: Config } | null = null;
  const runtime = (): { client: MastodonStatusesClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new MastodonStatusesClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const statuses = await client.list();
      return {
        subjects: statuses.filter((status) => matchesFilters(config, status, params)).map((status) => subjectFromStatus(config, status)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      const id = parseStatusSubjectId(params.id);
      if (id.instanceUrl !== config.instanceUrl) throw new Error(`Mastodon id was created for ${id.instanceUrl}, but MASTODON_INSTANCE_URL is ${config.instanceUrl}`);
      return subjectFromStatus(config, await client.get(id.statusId));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["public", "unlisted", "private", "direct", "sensitive", "unknown"],
        status_dispatch_hints: [
          { native_status: "public", status: "done" },
          { native_status: "unlisted", status: "done" },
          { native_status: "private", status: "done" },
          { native_status: "direct", status: "done" },
          { native_status: "sensitive", status: "done" },
        ],
        custom_fields: ["instance_url", "timeline", "hashtag", "status_id", "uri", "account", "reblogs_count", "favourites_count", "replies_count", "visibility", "sensitive", "spoiler_text", "language", "tags", "media_attachments", "application", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  MastodonStatusesClient,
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
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Mastodon public statuses subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "MASTODON_INSTANCE_URL", description: `Optional Mastodon instance URL. Defaults to ${DEFAULT_INSTANCE_URL}.`, required: false },
    { name: "MASTODON_TIMELINE", description: "Optional timeline mode: tag or public. Defaults to tag.", required: false },
    { name: "MASTODON_HASHTAG", description: "Optional hashtag for tag timeline. Defaults to opensource.", required: false },
    { name: "MASTODON_LOCAL", description: "Optional boolean local timeline filter.", required: false },
    { name: "MASTODON_REMOTE", description: "Optional boolean remote timeline filter.", required: false },
    { name: "MASTODON_ONLY_MEDIA", description: "Optional boolean media-only timeline filter.", required: false },
    { name: "MASTODON_ACCESS_TOKEN", description: "Optional Mastodon access token for instances that require authenticated reads.", required: false },
    { name: "MASTODON_QUERY", description: "Optional local text query applied to statuses.", required: false },
    { name: "MASTODON_LIMIT", description: "Optional maximum status count from 1 to 40. Defaults to 40.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
