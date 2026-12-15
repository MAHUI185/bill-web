
(function () {
  const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(navigator.userAgent)
  const SUPABASE_PROXY = 'https://api.mahui.pw'
  const SUPABASE_DIRECT = 'https://gpjdzgakvqhnpykuqbfr.supabase.co'
  const SUPABASE_URL = IS_MOBILE ? SUPABASE_PROXY : SUPABASE_DIRECT
  const SUPABASE_KEY = 'sb_publishable_vUAhYoF1D51WyWlPnLzSlA_JDBODtaW'

  const qs = new URLSearchParams(location.search)
  const WH = qs.get('wh') || '8108'

  if (!window.supabase || !window.supabase.createClient) {
    document.getElementById('msg').innerHTML = '<span class="err">排队组件加载失败，请检查网络后刷新</span>'
    return
  }

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)

  async function apiFetch(input, init = {}) {
    const url = typeof input === 'string' ? input : (input && input.url) || ''
    if (!IS_MOBILE || !url.startsWith(SUPABASE_PROXY)) return fetch(input, init)
    const u = new URL(url)
    return fetch(u.pathname + u.search, init)
  }

  const msgEl = document.getElementById('msg')
  const btn = document.getElementById('submit')

  btn.onclick = async () => {
    const plate = document.getElementById('plate').value.trim().toUpperCase()
    const phone = document.getElementById('phone').value.trim()
    const name = document.getElementById('name').value.trim()
    const boxes = Number(document.getElementById('boxes').value.trim() || 0)

    if (!plate) return msgEl.innerHTML = '<span class="err">请填写车牌号</span>'
    if (!phone || !name) return msgEl.innerHTML = '<span class="err">请填写手机号和司机姓名</span>'
    if (!/^1\d{10}$/.test(phone)) return msgEl.innerHTML = '<span class="err">手机号格式不正确</span>'
    if (!Number.isFinite(boxes) || boxes <= 0) return msgEl.innerHTML = '<span class="err">请填写箱数</span>'

    btn.disabled = true
    btn.innerText = '签到中...'
    msgEl.innerHTML = ''

    try {
      const { data, error } = await sb.rpc('create_driver_walkin', {
        p_warehouse: WH,
        p_plate: plate,
        p_driver_name: name,
        p_driver_phone: phone,
        p_boxes: isNaN(boxes) ? 0 : boxes
      })
      if (error) throw error
      const r = Array.isArray(data) ? data[0] : data
      if (!r || !r.ok) {
        msgEl.innerHTML = '<span class="err">' + ((r && r.message) || '签到失败') + '</span>'
        btn.disabled = false
        btn.innerText = '签到排队'
        return
      }

      document.getElementById('result').innerHTML = `
        <div class="ok">${r.message || '签到成功'}</div>
        <div class="code">${r.code || ''}</div>
        <div class="sub">请保留此预约码，等待叫号</div>
        <a href="./track.html?code=${encodeURIComponent(r.code || '')}">查看排队进度 / 等待叫号</a>
      `
      btn.style.display = 'none'
      msgEl.innerHTML = ''
    } catch (e) {
      msgEl.innerHTML = '<span class="err">签到失败：' + (e.message || e) + '</span>'
      btn.disabled = false
      btn.innerText = '签到排队'
    }
  }
})()
