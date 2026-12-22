const { app, dialog } = require("electron")

// Take the lock before loading the UI or opening the database.
const stopping = process.argv.includes("--stop")
if (!app.requestSingleInstanceLock({ stopping }) || stopping) {
  // The command process has no windows or state to flush.
  app.exit(0)
} else {
  process.env.NODE_ENV = "production"
  let restore
  app.on("second-instance", (_, _argv, _cwd, data) => {
    if (data?.stopping) app.quit()
    else restore?.()
  })
  app
    .whenReady()
    .then(() => import("./main.ts"))
    .then(async ({ start }) => {
      restore = await start()
    })
    .catch((error) => {
      dialog.showErrorBox("启动失败", String(error))
      app.quit()
    })
}
