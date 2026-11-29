import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const PROXY = 'https://api.mahui.pw'
const DIRECT = 'https://gpjdzgakvqhnpykuqbfr.supabase.co'
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent || '')

// 手机端：代理优先，5 秒超时/502/504/网络错误自动切直连；电脑端直连
async function apiFetch(input, init = {}) {
  const url = typeof input === 'string' ? input : (input && input.url) || ''
  if (!IS_MOBILE || !url.startsWith(PROXY)) return fetch(input, init)

  const directUrl = DIRECT + url.slice(PROXY.length)
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, 5000)
  if (init.signal) init.signal.addEventListener('abort', () => ctrl.abort(), { once: true })

  try {
    const res = await fetch(input, { ...init, signal: ctrl.signal })
    clearTimeout(timer)
    if (res.status === 502 || res.status === 504) throw new Error('网关错误')
    return res
  } catch (e) {
    clearTimeout(timer)
    if (!timedOut && init.signal && init.signal.aborted) throw e
    console.warn('代理请求失败，切换直连：' + (e.message || e))
    return fetch(directUrl, init)
  }
}

export const supabase = createClient(
  IS_MOBILE ? PROXY : DIRECT,
  'sb_publishable_vUAhYoF1D51WyWlPnLzSlA_JDBODtaW',
  { global: { fetch: apiFetch } }
)
