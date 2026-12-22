import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import {
  biliUrl,
  episodeKey,
  type TV,
  type Episode,
  type Game,
  type LiveRoom,
  type Progress,
  tvStatuses,
  type TvStatus,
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
      PRAGMA user_version=3;
      COMMIT;
    `)
  }

  const version = db.prepare("PRAGMA user_version").get()?.user_version
  if (version === 1 || version === 2) {
    if (file !== ":memory:")
      db.prepare("VACUUM INTO ?").run(file + ".v" + version + "-" + Date.now() + ".bak")
    db.exec("BEGIN")
    try {
      db.exec(`UPDATE tv_resources SET data = json_set(json_remove(data, '$.enabled'), '$.status',
        CASE WHEN json_extract(data, '$.enabled') = 0 THEN 'disabled' ELSE 'visible' END)`)
      if (version === 2) {
        // A single cast could have stored several episodes under one id.
        const rows = db.prepare("SELECT * FROM cast_history ORDER BY updated DESC").all() as Array<{
          id: string
          name: string
          url: string
          position: number
          duration: number
          updated: number
        }>
        const groups = new Map<string, typeof rows>()
        for (const row of rows) {
          const previous = groups.get(row.id)
          if (previous) previous.push(row)
          else groups.set(row.id, [row])
        }
        for (const [oldId, group] of groups) {
          const id = db.prepare("SELECT 1 FROM tv_resources WHERE id=?").get(oldId) ? randomUUID() : oldId
          const episodes = new Map<string, Episode>()
          const history: Progress[] = []
          for (const { url, name, duration, position, updated } of group) {
            const key = episodeKey(url)
            if (episodes.has(key)) continue
            episodes.set(key, { key, url, name, duration, cover: "" })
            history.push({
              id,
              key,
              position,
              duration,
              updated,
              finished: duration > 0 && position >= duration,
            })
          }
          const { name, url } = group[0]
          saveTv({
            id,
            name: name.trim() || "临时投放",
            url,
            status: "temporary",
            needsParse: true,
            kind: episodes.size > 1 ? "合集" : "单集",
            description: "",
            cover: "",
            episodes: [...episodes.values()].reverse(),
          })
          for (const entry of history) progress(entry)
        }
        db.exec("DROP TABLE cast_history")
      }
      db.exec("PRAGMA user_version=3; COMMIT")
    } catch (error) {
      db.exec("ROLLBACK")
      throw error
    }
  }

  db.exec("CREATE TABLE IF NOT EXISTS live_rooms(id TEXT PRIMARY KEY, data TEXT NOT NULL)")
  // Keep current broadcast information in memory. Never restore a previous session's green dot.
  const rooms = new Map<string, LiveRoom>()
  for (const { data } of db.prepare("SELECT data FROM live_rooms ORDER BY rowid").all()) {
    const room = JSON.parse(String(data))
    rooms.set(room.id, { ...room, status: "unknown" })
  }
  function saveLive(room: LiveRoom) {
    const { status, ...saved } = { ...room, lastPlayed: rooms.get(room.id)?.lastPlayed }
    upsert("live_rooms", saved)
    rooms.set(room.id, { ...saved, status })
  }
  function playedLive(id: string) {
    const room = rooms.get(id)
    if (!room) return
    const lastPlayed = Date.now()
    db.prepare("UPDATE live_rooms SET data=json_set(data, '$.lastPlayed', ?) WHERE id=?").run(lastPlayed, id)
    rooms.set(id, { ...room, lastPlayed })
  }
  function updateLive(previous: LiveRoom, next: LiveRoom) {
    // A removal or re-import during the request takes precedence.
    if (rooms.get(previous.id) !== previous || next.id !== previous.id) return false
    if (previous.status === next.status && previous.title === next.title && previous.cover === next.cover)
      return false
    rooms.set(next.id, next)
    return true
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
  function snapshot(screenOnly = false) {
    const tv = db
      .prepare(`SELECT json_remove(data, '$.rank') AS data FROM tv_resources
        LEFT JOIN (SELECT id, MAX(updated) AS lastPlayed FROM watch_history GROUP BY id) USING(id)
        ORDER BY lastPlayed DESC, tv_resources.rowid ASC`)
      .all()
      .map(({ data }): TV => ({ ...JSON.parse(String(data)), episodes: [] }))
      .filter((item) => !screenOnly || item.status === "visible")
    const byId = new Map(tv.map((show) => [show.id, show]))
    for (const row of db.prepare("SELECT id,data FROM tv_episodes ORDER BY idx").all()) {
      byId.get(String(row.id))?.episodes.push(JSON.parse(String(row.data)))
    }
    const games = db
      .prepare(`SELECT json_remove(data, '$.rank') AS data, lastPlayed FROM games
        LEFT JOIN game_history USING(id) ORDER BY lastPlayed DESC, games.rowid ASC`)
      .all()
      .map(({ data, lastPlayed }): Game => ({ ...JSON.parse(String(data)), lastPlayed }))
    const history = db
      .prepare("SELECT * FROM watch_history ORDER BY updated DESC,rowid DESC")
      .all()
      .map((row) => ({ ...row, finished: Boolean(row.finished) }) as Progress)
      .filter((entry) => !screenOnly || byId.has(entry.id))
    const live = [...rooms.values()].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
    return { tv, games, live, history, settings: readSettings() }
  }
  function setTvStatus(id: string, status: TvStatus) {
    if (!Object.hasOwn(tvStatuses, status)) throw Error("无效的资源状态")
    const result = db
      .prepare("UPDATE tv_resources SET data=json_set(data, '$.status', ?) WHERE id=?")
      .run(status, id)
    if (!result.changes) throw Error("资源不存在")
  }
  function upsert(table: "tv_resources" | "games" | "live_rooms", data: { id: string }) {
    db.prepare(`INSERT INTO ${table} VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`).run(
      data.id,
      JSON.stringify(data),
    )
  }
  function saveTv(input: TV) {
    const { episodes, ...show } = input
    if (!Object.hasOwn(tvStatuses, show.status)) throw Error("无效的资源状态")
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
    db.exec("SAVEPOINT save_tv")
    try {
      upsert("tv_resources", show)
      const put = db.prepare(`INSERT INTO tv_episodes VALUES(?,?,?,?)
        ON CONFLICT(id,key) DO UPDATE SET data=excluded.data,idx=excluded.idx`)
      rows.forEach((episode, index) => put.run(show.id, episode.key, JSON.stringify(episode), index))
      const remove = db.prepare("DELETE FROM tv_episodes WHERE id=? AND key=?")
      for (const row of db.prepare("SELECT key FROM tv_episodes WHERE id=?").all(show.id)) {
        if (!keys.has(String(row.key))) remove.run(show.id, row.key)
      }
      db.exec("RELEASE save_tv")
    } catch (error) {
      db.exec("ROLLBACK TO save_tv; RELEASE save_tv")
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
    if (type === "live") {
      db.prepare("DELETE FROM live_rooms WHERE id=?").run(id)
      rooms.delete(id)
      return
    }
    if (type !== "tv" && type !== "games") throw Error("未知资源类型")
    const table = type === "tv" ? "tv_resources" : "games"
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id)
  }
  return {
    snapshot,
    saveTv,
    saveGame,
    saveLive,
    playedLive,
    updateLive,
    liveRooms: () => [...rooms.values()],
    played,
    progress,
    remove,
    readSettings,
    saveSettings,
    setTvStatus,
    close: () => db.close(),
  }
}
export type Library = ReturnType<typeof openLibrary>
