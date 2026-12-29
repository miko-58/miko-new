// 通信が途切れても認証セッションを終了できるよう、削除確認の待ち時間を制限する。
export async function logoutWithLocationCleanup(
  clear: (signal: AbortSignal) => Promise<void>,
  logout: () => Promise<void>,
  timeoutMs = 5000,
): Promise<boolean> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let confirmed = false
  try {
    const timeout = new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })
    confirmed = await Promise.race([clear(controller.signal).then(() => true), timeout])
  } catch {
    // 削除拒否と通信失敗はログアウト後に利用者へ通知する。
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
  await logout()
  return confirmed
}
