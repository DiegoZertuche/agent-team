import { DatabaseSync } from "node:sqlite";
import type { Agent, Task } from "./types.ts";

/** Goes up when the tables change. */
const VERSION = 4;
const SCHEMA = `
create table if not exists agents(
  name text primary key, role text not null, watches text, key_hash text not null,
  session text, workdir text, state text not null default 'new',
  idle_nudges integer not null default 0);
create table if not exists tasks(
  id integer primary key autoincrement, title text not null, body text not null default '',
  state text not null default 'ready', role text not null, created_by text not null, assignee text, reviewer text, holder text,
  verify integer not null default 0,
  needs text not null default '[]', files text not null default '[]', evidence text not null default '', note text not null default '',
  commit_id text not null default '', attempts integer not null default 0,
  base text not null default '', sent_back text not null default '', branch text not null default '', target text not null default '',
  passed text not null default '', verdict text not null default '');
create table if not exists wakes(
  id integer primary key autoincrement, agent text not null, text text not null, at integer not null,
  kind text not null default 'news', delivered integer);
create table if not exists asks(
  id integer primary key autoincrement, agent text not null, text text not null, thread text,
  kind text not null default 'question', answer text, at integer not null);
create table if not exists threads(id text primary key, agent_posts integer not null default 0, rests_until integer not null default 0);
create table if not exists posts(id text primary key, thread text not null, author text not null, text text not null, at integer not null);
create table if not exists guards(workdir text primary key, at integer not null);
create table if not exists memory(id integer primary key autoincrement, text text not null, by text not null, day text not null);
create table if not exists roles(name text primary key, text text not null, by text not null);
create table if not exists models(role text primary key, model text not null, effort text not null default '');
create table if not exists log(id integer primary key autoincrement, at integer not null, actor text not null, kind text not null, data text not null);
create table if not exists kv(key text primary key, value text not null);
`;

type Row = Record<string, any>;

/** One database file. SQLite makes each change whole and survives a restart. */
export class Store {
  db: DatabaseSync;
  constructor(file: string, readOnly = false) {
    this.db = new DatabaseSync(file, { readOnly });
    this.db.exec(readOnly ? "pragma busy_timeout=3000;" : "pragma journal_mode=wal; pragma busy_timeout=3000;");
    const { user_version: v } = this.one("pragma user_version")!;
    if (v !== VERSION && this.one("select 1 from sqlite_master where type='table'")) throw new Error(`${file} is from an earlier version of agent-team. Move it somewhere else to start again`);
    if (readOnly) return;
    this.db.exec(SCHEMA);
    if (!this.all("pragma table_info(tasks)").some((c) => c.name === "target")) this.db.exec("alter table tasks add column target text not null default ''"); // a team from before its work could go into several branches
    this.db.exec(`pragma user_version=${VERSION}`);
  }
  all(sql: string, ...a: any[]): Row[] { return this.db.prepare(sql).all(...a) as Row[]; }
  one(sql: string, ...a: any[]): Row | undefined { return this.db.prepare(sql).get(...a) as Row | undefined; }
  run(sql: string, ...a: any[]) { return this.db.prepare(sql).run(...a); }
  tx<T>(f: () => T): T {
    this.db.exec("begin immediate");
    try { const r = f(); this.db.exec("commit"); return r; }
    catch (e) { this.db.exec("rollback"); throw e; }
  }
  get(key: string): string | null { return (this.one("select value from kv where key=?", key)?.value as string) ?? null; }
  set(key: string, value: string | null) {
    if (value === null) this.run("delete from kv where key=?", key);
    else this.run("insert into kv values(?,?) on conflict(key) do update set value=excluded.value", key, value);
  }
  log(actor: string, kind: string, data: unknown = {}) {
    this.run("insert into log(at,actor,kind,data) values(?,?,?,?)", Date.now(), actor, kind, JSON.stringify(data));
  }
  agents(): Agent[] { return this.all("select name,role,watches,session,workdir,state from agents order by rowid") as Agent[]; }
  agent(name: string): Agent | undefined { return this.agents().find((a) => a.name === name); }
  tasks(): Task[] { return this.all("select * from tasks order by id").map(toTask); }
  task(id: number): Task | undefined { const r = this.one("select * from tasks where id=?", id); return r && toTask(r); }
  close() { this.db.close(); }
}
function toTask(r: Row): Task { return { ...r, target: r.target ?? "", verify: !!r.verify, needs: JSON.parse(r.needs), files: JSON.parse(r.files) } as Task; }
