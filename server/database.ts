import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import {
  biliUrl,
  episodeKey,
  type TV,
  type Episode,
  type Game,
  type Progress,
  type CastHistory,
  type Settings,
} from "../shared/model.ts"

export function openLibrary(file: string) {
  const db = new DatabaseSync(file)
  db.exec("PRAGMA foreign_keys=ON")
  if (!db.prepare("PRAGMA user_version").get()?.user_version) {
    db.exec(`
      BEGIN;
      CREATE TABLE tv_resources(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE tv_episodes(
        id TEXT REFERENCES tv_resources ON DELETE CASCADE, key TEXT, data TEXT NOT NULL, idx INTEGER,
        PRIMARY KEY(id,key)
      );
      CREATE TABLE watch_history(
        id TEXT, key TEXT, position REAL, duration REAL, updated INTEGER, finished INTEGER,
        PRIMARY KEY(id,key), FOREIGN KEY(id,key) REFERENCES tv_episodes ON DELETE CASCADE
      );
      CREATE TABLE games(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE game_history(id TEXT PRIMARY KEY REFERENCES games ON DELETE CASCADE, lastPlayed INTEGER, count INTEGER);
      CREATE TABLE settings(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
      PRAGMA user_version=1;
      COMMIT;
    `)
  }

  if (db.prepare("PRAGMA user_version").get()?.user_version === 1) {
    db.exec(`
      BEGIN;
      CREATE TABLE cast_history(
        url TEXT PRIMARY KEY, id TEXT NOT NULL, name TEXT NOT NULL, updated INTEGER, position REAL, duration REAL
      );
      PRAGMA user_version=2;
      COMMIT;
    `)
  }
  function saveCast(item: CastHistory) {
    db.prepare("INSERT OR REPLACE INTO cast_history VALUES(?,?,?,?,?,?)").run(
      biliUrl(item.url),
      item.id,
      item.name,
      item.updated,
      item.position,
      item.duration,
    )
  }

  const readSettings = (): Settings => {
    const row = db.prepare("SELECT data FROM settings WHERE id=1").get()
    return row
      ? JSON.parse(String(row.data))
      : { startup: true, bestQuality: true, hideDanmaku: true, autoplay: true }
  }
  function saveSettings(settings: Settings) {
    db.prepare("INSERT OR REPLACE INTO settings VALUES(1,?)").run(JSON.stringify(settings))
  }
  function snapshot() {
    const tv = db
      .prepare("SELECT data FROM tv_resources")
      .all()
      .map(({ data }): TV => ({ ...JSON.parse(String(data)), episodes: [] }))
      .sort((a, b) => a.rank - b.rank)
    const byId = new Map(tv.map((show) => [show.id, show]))
    for (const row of db.prepare("SELECT id,data FROM tv_episodes ORDER BY idx").all()) {
      byId.get(String(row.id))?.episodes.push(JSON.parse(String(row.data)))
    }
    const games = db
      .prepare("SELECT data,lastPlayed FROM games LEFT JOIN game_history USING(id)")
      .all()
      .map(({ data, lastPlayed }): Game => ({ ...JSON.parse(String(data)), lastPlayed }))
      .sort((a, b) => a.rank - b.rank)
    const casts = db.prepare("SELECT * FROM cast_history ORDER BY updated DESC").all() as CastHistory[]
    const history = db
      .prepare("SELECT * FROM watch_history ORDER BY updated DESC,rowid DESC")
      .all()
      .map((row) => ({ ...row, finished: Boolean(row.finished) }) as Progress)
    return { tv, games, casts, history, settings: readSettings() }
  }
  function upsert(table: "tv_resources" | "games", data: { id: string }) {
    db.prepare(`INSERT INTO ${table} VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`).run(
      data.id,
      JSON.stringify(data),
    )
  }
  function saveTv(input: TV) {
    const { episodes, ...show } = input
    show.id ||= randomUUID()
    show.url = biliUrl(show.url)
    if (!show.name.trim() || !episodes.length) throw Error("请填写名称，并至少保留一集")
    const keys = new Set<string>()
    const rows = episodes.map((item): Episode => {
      const key = episodeKey(item.url)
      if (keys.has(key)) throw Error("选集地址重复，请检查：" + item.name)
      keys.add(key)
      return { ...item, key, url: biliUrl(item.url) }
    })
    db.exec("BEGIN")
    try {
      upsert("tv_resources", show)
      const put = db.prepare(`INSERT INTO tv_episodes VALUES(?,?,?,?)
        ON CONFLICT(id,key) DO UPDATE SET data=excluded.data,idx=excluded.idx`)
      rows.forEach((episode, index) => put.run(show.id, episode.key, JSON.stringify(episode), index))
      const remove = db.prepare("DELETE FROM tv_episodes WHERE id=? AND key=?")
      for (const row of db.prepare("SELECT key FROM tv_episodes WHERE id=?").all(show.id)) {
        if (!keys.has(String(row.key))) remove.run(show.id, row.key)
      }
      db.exec("COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
    return show.id
  }
  function saveGame(input: Game) {
    if (!input.name.trim() || !input.url.trim()) throw Error("请填写名称和启动地址")
    if (input.mode === "exe") {
      if (!/\.exe$/i.test(input.url) || !input.args.every((arg) => typeof arg === "string"))
        throw Error("请指定 EXE 路径和有效参数")
    } else if (input.mode !== "uri" || !/^[a-z][\w+.-]*:\/\//i.test(input.url)) throw Error("请填写协议地址")
    const id = input.id || randomUUID()
    upsert("games", { ...input, id })
    return id
  }
  function played(id: string) {
    db.prepare(
      `INSERT INTO game_history VALUES(?,?,1)
      ON CONFLICT(id) DO UPDATE SET lastPlayed=excluded.lastPlayed,count=count+1`,
    ).run(id, Date.now())
  }
  function progress(p: Progress) {
    db.prepare(
      `INSERT OR REPLACE INTO watch_history SELECT ?,?,?,?,?,?
      WHERE EXISTS (SELECT 1 FROM tv_episodes WHERE id=? AND key=?)`,
    ).run(p.id, p.key, p.position, p.duration, p.updated, Number(p.finished), p.id, p.key)
  }
  function remove(type: string, id: string) {
    if (type !== "tv" && type !== "games") throw Error("未知资源类型")
    const table = type === "tv" ? "tv_resources" : "games"
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id)
  }
  return {
    snapshot,
    saveTv,
    saveGame,
    played,
    progress,
    remove,
    readSettings,
    saveSettings,
    saveCast,
    close: () => db.close(),
  }
}
export type Library = ReturnType<typeof openLibrary>
