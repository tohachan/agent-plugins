// Preloaded only by the contract test's child process, before upstream initializes.
Object.assign(process.env, {
  HOME: process.cwd(), USERPROFILE: process.cwd(), TMPDIR: process.cwd(),
  TEMP: process.cwd(), TMP: process.cwd(), FIGMA_WS_PORT: '19223',
})
