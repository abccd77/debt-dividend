/**
 * debt-dividend v7 runtime configuration (mirrors site/config.json for zero-fetch file:// offline compatibility).
 * Locked to pure black (#0B0D11), pure Chinese, and official Bilibili embed BV1sTgo6cE9t (t=12s).
 */
window.DEBT_DIVIDEND_CONFIG = Object.freeze({
  statsEndpoint: "https://debt-dividend-stats.debt-dividend-api.workers.dev",
  enableLocalDebugStats: false,
  repoUrl: "https://github.com/abccd77/debt-dividend",
  bilibiliBvid: "BV1sTgo6cE9t",
  bilibiliClimaxStartSec: 12,
  bilibiliClimaxVerified: true,
  bilibiliClimaxNote: "Burned-in lyric frame reported verified at 00:12 (昨日一去不复回; 00:21–00:26 开心比什么都贵); audio not blind-listened in headless browser — optional micro-tweak to 15–16s for the isolated 哦也 cue."
});
