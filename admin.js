// admin.js — 管理后台（2026-11-07 终极完整版：含财务对账、网络降级、单据多选汇总）

let ctx = null
let operatorName = '未知'

function isValidSpec(spec) {
  if (!spec) return false
  return /^1\*1\*[1-9]\d*$/.test(String(spec).trim())
}
const SIZE_EMPTY_MSG = '长、宽、高、重量为必填，请到「商品资料」补全'

// ★ 全局请求容错机制：优先走代理，失败或超时自动切直连
async function safeFetch(path, options = {}) {
  const primaryUrl = `https://api.mahui.pw${path}`
  const fallbackUrl = `https://gpjdzgakvqhnpykuqbfr.supabase.co${path}`

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 5000)

  try {
    const res = await fetch(primaryUrl, { ...options, signal: controller.signal })
    clearTimeout(timeoutId)
    if (res.status === 502 || res.status === 504) throw new Error('Gateway Error')
    return res
  } catch (err) {
    clearTimeout(timeoutId)
    console.warn(`代理请求失败，自动切换直连: ${err.message}`)
    return await fetch(fallbackUrl, options)
  }
}

export async function renderAdmin(view, context) {
  ctx = context

  if (context.currentRole) {
    const { data: au } = await context.supabase.from('admin_users')
      .select('name').eq('id', context.currentUser.id).maybeSingle()
    operatorName = au?.name || context.currentProfile?.contact_name || '管理员'
  } else {
    operatorName = context.currentProfile?.contact_name
      || context.currentProfile?.vendor_name || '未知'
  }
  ctx.operatorName = operatorName

  let adminWhs = []
  let adminFeatureSet = new Set()
  if (context.currentRole === 'super_admin') {
    const { data } = await context.supabase.from('warehouse')
      .select('warehouse_code, warehouse_name').eq('status', 1).order('warehouse_code')
    adminWhs = data || []
  } else {
    const { data: vw } = await context.supabase.from('vendor_warehouse')
      .select('warehouse_code, features').eq('vendor_id', context.currentUser.id)
    ;(vw || []).forEach(x => {
      ;(x.features || []).forEach(f => adminFeatureSet.add(f))
    })
    const codes = (vw || []).map(x => x.warehouse_code)
    if (codes.length) {
      const { data } = await context.supabase.from('warehouse')
        .select('warehouse_code, warehouse_name').in('warehouse_code', codes).eq('status', 1).order('warehouse_code')
      adminWhs = data || []
    }
  }
  const savedWh = localStorage.getItem('admin_wh') || ''
  if (context.currentRole === 'super_admin') {
    ctx.adminWarehouse = adminWhs.some(w => w.warehouse_code === savedWh) ? savedWh : ''
  } else {
    ctx.adminWarehouse = adminWhs.some(w => w.warehouse_code === savedWh) ? savedWh : (adminWhs[0]?.warehouse_code || '')
  }
  ctx.adminWhs = adminWhs.map(w => w.warehouse_code)

  let menuHtml = ''
  let defaultTab = 'bills'
  if (context.currentRole === 'super_admin') {
    menuHtml = `
      <button data-t="bills" class="active">单据管理</button>
      <button data-t="billing">财务对账</button>
      <button data-t="qc">质检报告</button>
      <button data-t="vendors">厂商管理</button>
      <button data-t="logistics">物流商管理</button>
      <button data-t="admins">管理员管理</button>
      <button data-t="base">基础数据</button>
      <button data-t="logs">日志</button>
      <button data-t="ann">公告管理</button>
      <button data-t="sys">系统配置</button>
      <button data-t="qr">签到二维码</button>
    `
    defaultTab = 'bills'
  } else if (context.currentRole === 'admin') {
    let keys = ADMIN_MENU_FEATURES.map(([k]) => k).filter(k => adminFeatureSet.has(k))
    if (!keys.length) keys = DEFAULT_ADMIN_FEATURES.slice()
    const labelMap = Object.fromEntries(ADMIN_MENU_FEATURES)
    menuHtml = keys.map((k, i) =>
      `<button data-t="${k}" ${i === 0 ? 'class="active"' : ''}>${labelMap[k] || k}</button>`
    ).join('')
    defaultTab = keys[0] || 'vendors'
  } else {
    menuHtml = `
      <button data-t="bills" class="active">单据管理</button>
    `
    defaultTab = 'bills'
  }

  view.innerHTML = `
    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
        <h2 style="margin:0;">管理后台</h2>
        <div style="display:flex; gap:8px; align-items:center;">
          ${adminWhs.length && (isSuper() || adminWhs.length > 1) ? `<select id="admin-wh" title="当前仓库" style="margin:0;min-width:150px;">
            ${isSuper() ? `<option value="" ${!ctx.adminWarehouse ? 'selected' : ''}>全部仓库</option>` : ''}
            ${adminWhs.map(w => `<option value="${w.warehouse_code}" ${ctx.adminWarehouse === w.warehouse_code ? 'selected' : ''}>${w.warehouse_name || w.warehouse_code}</option>`).join('')}
          </select>` : ''}
          <button class="secondary" id="btn-goto-fill">去代报数据</button>
        </div>
      </div>
      <div class="tabs" id="admin-tabs">
        ${menuHtml}
      </div>
      <div id="admin-view"></div>
    </div>`

  document.getElementById('btn-goto-fill').onclick = () => {
    const navFillBtn = document.querySelector('#nav button[data-k="fill"]')
    if (navFillBtn) navFillBtn.click()
  }
  if (isHfAdminOnly()) {
    const fillBtn = document.getElementById('btn-goto-fill')
    if (fillBtn) fillBtn.style.display = 'none'
  }

  document.querySelectorAll('#admin-tabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#admin-tabs button').forEach(x => x.classList.remove('active'))
      b.classList.add('active')
      renderTab(b.dataset.t)
    }
  })
  const whSel = document.getElementById('admin-wh')
  if (whSel) {
    whSel.onchange = () => {
      ctx.adminWarehouse = whSel.value
      localStorage.setItem('admin_wh', whSel.value)
      const active = document.querySelector('#admin-tabs button.active')?.dataset.t || defaultTab
      renderTab(active)
    }
  }
  renderTab(defaultTab)
}

async function renderTab(key) {
  const v = document.getElementById('admin-view')
  v.innerHTML = '<p>加载中...</p>'
  try {
    if (key === 'dock_queue') return renderDockQueue(v) // ★ 新增
    if (key === 'bills') return renderBills(v)
    if (key === 'billing') return renderBillingAdmin(v) // ★ 新增财务对账
    if (key === 'qc') return renderQCAdmin(v)
    if (key === 'vendors') return renderVendors(v)
    if (key === 'logistics') return renderLogistics(v)
    if (key === 'admins') return renderAdmins(v)
    if (key === 'base') return renderBase(v)
    if (key === 'logs') return renderLogs(v)
    if (key === 'ann') return renderAnnouncements(v)
    if (key === 'sys') return renderSys(v)
    if (key === 'logs') return renderLogs(v)
    if (key === 'dockmaster') return renderDockMaster(v)
    if (key === 'qr') return renderHFQr(v)
  } catch (e) {
    console.error(e)
    v.innerHTML = ctx.msg('加载失败，请刷新重试', false)
  }
}

function isSuper() {
  return ctx.currentRole === 'super_admin'
}

const ADMIN_MENU_FEATURES = [
  ['vendors', '厂商管理'],
  ['logistics', '物流商管理'],
  ['bills', '单据管理'],
  ['qc', '质检报告'],
  ['billing', '财务对账'],
  ['logs', '日志'],
  ['dockmaster', '码头/收货员'],
  ['qr', '签到二维码']
]
const DEFAULT_ADMIN_FEATURES = ['vendors', 'logistics']

// 普通管理员只允许看到自己授权仓库
function accessibleWhs(list) {
  const arr = list || []
  if (isSuper()) return arr
  const allowed = new Set(ctx.adminWhs || [])
  return arr.filter(w => allowed.has(w.warehouse_code))
}

// 仅合肥仓管理员：不显示代报，日志只看排队日志
function isHfAdminOnly() {
  if (isSuper()) return false
  const ws = ctx.adminWhs || []
  return ws.length === 1 && ws[0] === '8108'
}

// 只有一个授权仓时不需要再点选
function singleWhStyle(list) {
  return (list && list.length === 1) ? 'display:none;' : ''
}

function openDockBoard(wh, token, name) {
  if (!wh || !token) return alert('该仓库还没有看板密钥')
  window.open(
    './dock.html?wh=' + encodeURIComponent(wh) +
    '&k=' + encodeURIComponent(token) +
    '&n=' + encodeURIComponent(name || ''),
    '_blank'
  )
}

async function openBoardPicker() {
  const { data: whs } = await ctx.supabase.from('warehouse')
    .select('warehouse_code, warehouse_name, board_token')
    .eq('status', 1)
    .order('warehouse_code')

  let list = whs || []

  if (!isSuper()) {
    const allowed = new Set(ctx.adminWhs || [])
    if (!allowed.size) {
      const { data: vw } = await ctx.supabase.from('vendor_warehouse')
        .select('warehouse_code')
        .eq('vendor_id', ctx.currentUser.id)
      ;(vw || []).forEach(x => allowed.add(x.warehouse_code))
      ctx.adminWhs = Array.from(allowed)
    }
    list = list.filter(w => allowed.has(w.warehouse_code))
  }

  if (!list.length) return alert('没有可用仓库，请先给管理员授权仓库')

  const current = ctx.adminWarehouse || ''
  if (current) {
    const row = list.find(w => w.warehouse_code === current)
    if (row) return openDockBoard(row.warehouse_code, row.board_token, row.warehouse_name)
  }

  if (list.length === 1) {
    return openDockBoard(list[0].warehouse_code, list[0].board_token, list[0].warehouse_name)
  }

  const modal = document.createElement('div')
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
  modal.innerHTML = `
    <div style="background:#fff;border-radius:12px;padding:20px;width:420px;max-width:100%;">
      <h3 style="margin-bottom:6px;">打开码头看板</h3>
      <p style="font-size:13px;color:#666;margin-bottom:12px;">请选择要查看的仓库</p>
      <div style="display:flex;flex-direction:column;gap:8px;">
        ${list.map(w => `<button class="secondary" data-board-wh="${w.warehouse_code}" data-board-k="${w.board_token || ''}" data-board-n="${w.warehouse_name || ''}" style="text-align:left;">
          ${w.warehouse_name || w.warehouse_code}
        </button>`).join('')}
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:12px;">
        <button class="secondary small" id="board-pick-cancel">取消</button>
      </div>
    </div>`
  document.body.appendChild(modal)
  modal.querySelector('#board-pick-cancel').onclick = () => modal.remove()
  modal.querySelectorAll('[data-board-wh]').forEach(b => {
    b.onclick = () => {
      modal.remove()
      openDockBoard(b.dataset.boardWh, b.dataset.boardK, b.dataset.boardN)
    }
  })
}

async function logOp(action, target, detail = {}) {
  try {
    await ctx.supabase.from('operation_log').insert({
      operator_id: ctx.currentUser.id,
      operator_name: ctx.operatorName,
      action,
      target,
      warehouse_code: ctx.adminWarehouse || null,
      detail
    })
  } catch (e) {
    console.warn('写操作日志失败', e)
  }
}

const ACTION_CN = {
  create_vendor: '创建厂商', batch_import_vendor: '批量导入厂商', update_vendor: '修改厂商',
  delete_vendor: '删除厂商', toggle_vendor: '启用/禁用厂商', grant_vendor_warehouse: '授权厂商仓库',
  reset_vendor_pwd: '重置厂商密码', create_logistics: '创建物流商', delete_logistics: '删除物流商',
  grant_logistics_vendors: '修改物流商负责厂商', reset_logistics_pwd: '重置物流商密码',
  create_admin: '创建管理员', update_admin: '修改管理员', delete_admin: '删除管理员',
  toggle_admin: '启用/禁用管理员', reset_admin_pwd: '重置管理员密码',
  import_bills: '导入单据', export_bills: '导出单据', export_bills_admin: '导出代报单据',
  update_bill: '修改单据', delete_bill: '删除单据', delete_qc: '删除质检报告', export_qc: '导出质检报告',
  create_warehouse: '新增仓库', delete_warehouse: '删除仓库', create_location: '新增仓位', delete_location: '删除仓位',
  create_store: '新增门店', delete_store: '删除门店', create_product: '新增商品', delete_product: '删除商品',
  create_deadline: '新增提报时间段', delete_deadline: '删除提报时间段', create_holiday: '新增节假日', delete_holiday: '删除节假日',
  create_bypass: '新增强制放行', delete_bypass: '删除强制放行', save_cleanup_config: '修改清理配置',
  save_system_config: '保存系统配置', delete_system_config: '删除系统配置', add_version: '新增版本记录',
  publish_announcement: '发布公告', archive_announcement: '下线公告',
  release: '释放码头'
}

// ================= 1. 提报进度 =================
// ================= 2. 单据管理 =================
async function renderBills(v) {
  const { data: whsRaw } = await ctx.supabase.from('warehouse').select('*').eq('status', 1)
  const whs = accessibleWhs(whsRaw)
  const { data: vendors } = await ctx.supabase.from('vendor_profile').select('vendor_code, vendor_name').eq('account_type', 'vendor')
  const vMap = {}
  ;(vendors || []).forEach(x => { vMap[x.vendor_code] = x.vendor_name })

  v.innerHTML = `
    <div style="display:grid; grid-template-columns: 1fr; gap:16px; margin-bottom:16px;">
      <div class="card" style="box-shadow:none; margin:0; padding:16px;">
        <h2 style="margin-bottom:12px; font-size:16px;">导出 WMS 模板</h2>
        <div style="display:flex; gap:12px; margin-bottom:12px; align-items:center; flex-wrap:wrap;">
          <select id="exp-wh" style="flex:1; min-width:120px; margin:0;${singleWhStyle(whs)}">
            ${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}
          </select>
          <input id="exp-start" type="date" style="flex:1; min-width:130px; margin:0;" />
          <span style="color:#666; font-size:13px;">至</span>
          <input id="exp-end" type="date" style="flex:1; min-width:130px; margin:0;" />
          <label style="display:flex; align-items:center; gap:6px; margin:0; font-size:13px; color:#666; cursor:pointer; white-space:nowrap;">
            <input type="checkbox" id="exp-include" style="width:auto; margin:0;" /> 包含已导出
          </label>

          <select id="exp-type" style="flex:0 0 140px; margin:0; font-weight:bold; color:#1677ff;" onchange="document.getElementById('multi-select-wrap').style.display = this.value === 'summary' ? 'inline-block' : 'none'">
            <option value="wms">WMS 标准模板</option>
            <option value="summary">出库配单汇总表</option>
          </select>

          <div id="multi-select-wrap" style="position:relative; display:none; margin:0;">
            <button id="ms-btn" class="secondary" style="height:32px; padding:0 12px; background:#fff7e6; border-color:#ffd591; color:#d46b08; font-weight:bold;">
              <span id="ms-btn-text">全部出库类型</span> <span style="font-size:10px;">▼</span>
            </button>
            <div id="ms-dropdown" style="position:absolute; top:36px; left:0; background:#fff; border:1px solid #d9d9d9; border-radius:6px; box-shadow:0 4px 12px rgba(0,0,0,0.1); padding:8px; z-index:100; width:200px; display:none;">
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px; border-bottom:1px solid #eee; margin-bottom:4px; color:#1677ff; font-weight:bold;">
                <input type="checkbox" id="chk-all" style="width:14px; height:14px; margin:0;" onchange="toggleAll(this.checked)"> 全部出库类型
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px;">
                <input type="checkbox" class="type-chk" value="VMI出库" style="width:14px; height:14px; margin:0;"> VMI出库
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px;">
                <input type="checkbox" class="type-chk" value="DSP出库" style="width:14px; height:14px; margin:0;"> DSP出库
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px; color:#1677ff; font-weight:bold; border-top:1px dashed #eee; margin-top:4px;">
                <input type="checkbox" id="chk-jzx" style="width:14px; height:14px; margin:0;" onchange="toggleJzx(this.checked)"> 全部济转西
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px;">
                <input type="checkbox" class="type-chk jzx-chk" value="济转西RT(留库)" style="width:14px; height:14px; margin:0;"> 济转西RT(留库)
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px;">
                <input type="checkbox" class="type-chk jzx-chk" value="济转西RT(越库)" style="width:14px; height:14px; margin:0;"> 济转西RT(越库)
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px;">
                <input type="checkbox" class="type-chk jzx-chk" value="济转西DSP(留库)" style="width:14px; height:14px; margin:0;"> 济转西DSP(留库)
              </label>
              <label style="display:flex; align-items:center; gap:8px; padding:6px 8px; cursor:pointer; font-size:13px;">
                <input type="checkbox" class="type-chk jzx-chk" value="济转西DSP(越库)" style="width:14px; height:14px; margin:0;"> 济转西DSP(越库)
              </label>
            </div>
          </div>
          
          <button id="btn-export" style="flex:0 0 80px;">导出</button>
          <button id="btn-export-admin" class="secondary" style="flex:0 0 100px; background:#e6f4ff; border-color:#91caff; color:#1677ff;">导出代报</button>
        </div>
        <div id="export-msg"></div>
      </div>
    </div>

    <div class="card" style="box-shadow:none; padding:16px; margin:0;" id="bill-query-card">
      <h2 style="margin-bottom:12px; font-size:16px;">单据查询</h2>
      
      <div style="display:flex; gap:12px; margin-bottom:12px; align-items:center;">
        <input id="b-search" placeholder="输入厂商名称/厂编/单号查询" style="flex:2; margin:0;" />
        <select id="b-wh" style="flex:1; margin:0;">
          <option value="">全部仓库</option>
          ${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}
        </select>
        <select id="b-exported" style="flex:1; margin:0;">
          <option value="">全部状态</option>
          <option value="0">未导出</option>
          <option value="1">已导出</option>
        </select>
        <button id="btn-b-search" class="secondary" style="flex:0 0 auto;">查询明细</button>
      </div>

      <div style="display:flex; align-items:center; background:#f8f9fa; padding:8px 12px; border-radius:6px; border:1px solid #eee; margin-bottom:12px;">
        <span style="font-size:13px; color:#666; margin-right:8px;">统计区间：</span>
        <input id="stat-start" type="date" style="width:130px; margin:0; padding:4px 8px;" />
        <span style="font-size:13px; color:#666; margin:0 8px;">至</span>
        <input id="stat-end" type="date" style="width:130px; margin:0; padding:4px 8px;" />
        
        <div id="stat-result-display" style="flex:1; display:flex; align-items:center; padding-left:16px; margin-left:16px; border-left:1px solid #ddd; min-height:24px;">
          <span style="color:#999; font-size:13px;">未统计</span>
        </div>
        
        <button id="btn-stat" class="secondary" style="flex:0 0 auto; background:#e6f4ff; border-color:#91caff; color:#1677ff;">统计箱数</button>
      </div>

      <div class="scroll" id="query-result-box" style="max-height: calc(100vh - 400px); overflow: auto;">
        <table>
          <tr><th>ID</th><th>来源单号</th><th>类型</th><th>厂编</th><th>厂商名称</th><th>仓库</th><th>商品</th><th>数量</th><th>已导出</th><th>时间</th><th>操作</th></tr>
          <tbody id="b-body"></tbody>
        </table>
      </div>
      
      <div id="bill-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;">
      </div>
    </div>
    <div id="admin-edit-bill-panel"></div>`

  const msBtn = document.getElementById('ms-btn')
  const msDropdown = document.getElementById('ms-dropdown')
  
  if (msBtn && msDropdown) {
    msBtn.onclick = (e) => {
      e.preventDefault()
      msDropdown.style.display = msDropdown.style.display === 'block' ? 'none' : 'block'
    }
    document.addEventListener('click', function closeDropdown(e) {
      if (!document.getElementById('multi-select-wrap')?.contains(e.target)) {
        if(msDropdown) msDropdown.style.display = 'none'
      }
    })
  }

  window.toggleAll = (checked) => {
    document.querySelectorAll('.type-chk').forEach(chk => chk.checked = checked)
    document.getElementById('chk-jzx').checked = checked
    updateMsBtnText()
  }
  window.toggleJzx = (checked) => {
    document.querySelectorAll('.jzx-chk').forEach(chk => chk.checked = checked)
    syncAllState()
  }
  document.querySelectorAll('.type-chk').forEach(chk => {
    chk.onchange = () => {
      const jzxChks = document.querySelectorAll('.jzx-chk')
      document.getElementById('chk-jzx').checked = Array.from(jzxChks).every(c => c.checked)
      syncAllState()
    }
  })
  function syncAllState() {
    const allChks = document.querySelectorAll('.type-chk')
    document.getElementById('chk-all').checked = Array.from(allChks).every(c => c.checked)
    updateMsBtnText()
  }
  function updateMsBtnText() {
    const checkedCount = document.querySelectorAll('.type-chk:checked').length
    const totalCount = document.querySelectorAll('.type-chk').length
    const textEl = document.getElementById('ms-btn-text')
    if (checkedCount === 0 || checkedCount === totalCount) textEl.innerText = "全部出库类型"
    else textEl.innerText = `已选 ${checkedCount} 项`
  }

  const doExport = async (submitterType = null, isDelegate = false) => {
    const warehouse_code = document.getElementById('exp-wh').value
    const start_date = document.getElementById('exp-start').value
    const end_date = document.getElementById('exp-end').value
    if (!start_date || !end_date) return alert('请选择完整的开始和结束日期')
    
    const include_exported = document.getElementById('exp-include')?.checked || false
    const btn = isDelegate ? document.getElementById('btn-export-admin') : document.getElementById('btn-export')
    const originalText = btn.innerText
    btn.disabled = true
    btn.innerText = '查询数据中...'
    const msgEl = document.getElementById('export-msg')
    msgEl.innerHTML = '<span style="color:#1677ff;font-size:13px;">正在拉取数据，请稍候...</span>'

    try {
      let allBills = []
      let page = 0
      const pageSize = 1000
      let hasMore = true

      while (hasMore) {
        let q = ctx.supabase.from('bill_order').select('*')
          .neq('bill_type', '无单预约')
          .eq('warehouse_code', warehouse_code)
          .gte('created_at', start_date + 'T00:00:00+08:00')
          .lte('created_at', end_date + 'T23:59:59+08:00')
          .order('id', { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1)
        
        if (!include_exported) q = q.eq('exported', false)
        if (submitterType) q = q.eq('submitter_type', submitterType)
        
        const { data, error } = await q
        if (error) throw error
        
        if (data && data.length > 0) {
          allBills = allBills.concat(data)
          page++
          msgEl.innerHTML = `<span style="color:#1677ff;font-size:13px;">已拉取 ${allBills.length} 条数据...</span>`
          if (data.length < pageSize) hasMore = false
        } else {
          hasMore = false
        }
      }

      if (allBills.length === 0) throw new Error('没有可导出的单据')

      msgEl.innerHTML = `<span style="color:#1677ff;font-size:13px;">正在生成 Excel (共 ${allBills.length} 条)...</span>`

      const IN_TYPES = ['VMI入库', 'DSP入库', '济转西RT(入库)', '济转西DSP(入库)']
      const OUT_TYPES = ['VMI出库', 'DSP出库', '济转西RT(留库)', '济转西RT(越库)', '济转西DSP(留库)', '济转西DSP(越库)']
      
      const inBills = allBills.filter(b => IN_TYPES.includes(b.bill_type))
      const outBills = allBills.filter(b => OUT_TYPES.includes(b.bill_type))

      const IN_HEADERS = ['来源单号','单据类型','供应商代码','货主代码','仓位代码','物流模式','商品代码','商品标识','包装规格','数量','单价','订单到效日期','到货日期','整单加工','商品备注','备注','分单标识','分单描述','皮重维度','皮重值','预约线路']
      const OUT_HEADERS = ['配单类型','货主代码','门店代码','物流方式','仓位代码','到效日期','配货日期','备注','来源单号','入库订单单号','商品代码','商品标识','包装规格','数量','单价','商品备注','组别','分单标识','分单描述']
      
      const fmtDate = (d) => { if(!d) return ''; const s=String(d); return s.includes('T')?s.slice(0,10):(s.includes(' ')?s.slice(0,10):s) }

      const inRows = inBills.map(b => [
        b.source_no || '', b.bill_type || '', b.vendor_code || '', b.owner_code || '',
        b.location_code || '', b.logistics_mode || '', b.product_code || '',
        null, // ★ 强制置空「商品标识」
        b.spec || '', b.quantity ?? '', b.price ?? '',
        fmtDate(b.effective_date), fmtDate(b.arrival_date), b.whole_process || '',
        b.product_remark || b.product_code || '无', b.remark || '', b.split_flag || '',
        b.split_desc || '', b.tare_dimension || null, b.tare_value ?? null, b.route || ''
      ])

      const outRows = outBills.map(b => {
        let storeCode = b.store_code || ''
        if (b.bill_type.includes('济转西')) {
          storeCode = '8205'
        }
        return [
          b.bill_type || '', b.owner_code || '', storeCode,
          b.logistics_mode || '', b.location_code || '',
          fmtDate(b.effective_date), fmtDate(b.pick_date), b.remark || '',
          b.source_no || '', b.inbound_order_no || '', b.product_code || '',
          null, // ★ 强制置空「商品标识」
          b.spec || '', b.quantity ?? '', b.price ?? '',
          b.product_remark || b.product_code || '无', b.group_name || '', b.split_flag || '', b.split_desc || ''
        ]
      })

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([IN_HEADERS, ...inRows]), '入库')
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([OUT_HEADERS, ...outRows]), '出库')
      
      const batchNo = `EXP${Date.now()}`
      XLSX.writeFile(wb, `${isDelegate ? '代报导出' : 'export'}_${batchNo}.xlsx`)

      msgEl.innerHTML = `<span style="color:#1677ff;font-size:13px;">Excel已下载，正在更新数据库状态（请勿关闭页面）...</span>`

      const ids = allBills.map(b => b.id)
      
      const { error: rpcErr } = await ctx.supabase.rpc('mark_bills_as_exported', {
        p_batch_no: batchNo,
        p_ids: ids,
        p_warehouse_code: warehouse_code,
        p_start_date: start_date,
        p_end_date: end_date,
        p_count: allBills.length,
        p_operator: ctx.operatorName || 'admin'
      })

      if (rpcErr) {
        console.error('更新单据状态失败:', rpcErr)
        msgEl.innerHTML = ctx.msg(`Excel已下载，但系统状态更新失败：${rpcErr.message}`, false)
      } else {
        msgEl.innerHTML = ctx.msg(isDelegate ? '代报数据导出成功，状态已更新' : '导出成功，状态已更新', true)
      }

      await logOp(isDelegate ? 'export_bills_admin' : 'export_bills', (isDelegate ? '导出代报 ' : '导出 ') + warehouse_code, { start_date, end_date })
      
      if (typeof search === 'function') search(0)

    } catch (err) {
      console.error('导出异常:', err)
      msgEl.innerHTML = ctx.msg(`导出失败：${err.message}`, false)
    } finally {
      btn.disabled = false
      btn.innerText = originalText
    }
  }

    const doExportSummary = async () => {
    const warehouse_code = document.getElementById('exp-wh').value
    const start_date = document.getElementById('exp-start').value
    const end_date = document.getElementById('exp-end').value
    if (!start_date || !end_date) return alert('请选择完整的开始和结束日期')

    const checkedChks = document.querySelectorAll('.type-chk:checked')
    const selectedTypes = Array.from(checkedChks).map(c => c.value)

    const btn = document.getElementById('btn-export')
    const originalText = btn.innerText
    btn.disabled = true
    btn.innerText = '拉取中...'
    const msgEl = document.getElementById('export-msg')
    msgEl.innerHTML = '<span style="color:#389e0d;font-size:13px;">正在拉取数据，请稍候...</span>'

    try {
      let allBills = []
      let page = 0
      const pageSize = 1000
      let hasMore = true

      // 分页拉取明细数据
      while (hasMore) {
        let q = ctx.supabase.from('bill_order').select('*')
          .neq('bill_type', '无单预约')
          .eq('warehouse_code', warehouse_code)
          .gte('created_at', start_date + 'T00:00:00+08:00')
          .lte('created_at', end_date + 'T23:59:59+08:00')

        if (selectedTypes.length > 0) {
          q = q.in('bill_type', selectedTypes)
        } else {
          q = q.not('bill_type', 'ilike', '%入库%')
        }

        q = q.order('created_at', { ascending: false }).range(page * pageSize, (page + 1) * pageSize - 1)
        const { data, error } = await q
        if (error) throw error

        if (data && data.length > 0) {
          allBills = allBills.concat(data)
          page++
          msgEl.innerHTML = `<span style="color:#389e0d;font-size:13px;">已拉取 ${allBills.length} 条数据...</span>`
          if (data.length < pageSize) hasMore = false
        } else {
          hasMore = false
        }
      }

      if (allBills.length === 0) throw new Error('该时间段没有符合条件的数据')

      // ★ 完全按截图模板组装数据
      const exportData = allBills.map(b => {
        let boxes = b.box_qty
        if (!boxes || boxes === 0) {
          const multiplier = Number(String(b.spec || '1').split('*').pop()) || 1
          boxes = Math.round((b.quantity || 0) / multiplier)
        }
        
        return {
          '提报时间': new Date(new Date(b.created_at).getTime() + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19),
          '货号': b.product_code || '',
          '品名': b.product_name || '',
          '箱数': boxes,
          '厂编': b.vendor_code || '',
          '厂商名称': vMap[b.vendor_code] || '',
          '门店代码': b.store_code || '',
          '到店日期': b.pick_date || ''
        }
      })

      // 生成并下载 Excel
      const ws = XLSX.utils.json_to_sheet(exportData)
      // 设置列宽：提报时间、货号、品名、箱数、厂编、厂商名称、门店代码、到店日期
      ws['!cols'] = [{wch:22}, {wch:15}, {wch:30}, {wch:10}, {wch:12}, {wch:30}, {wch:12}, {wch:15}]
      
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '出库明细')
      const whLabel = (whs || []).find(w => w.warehouse_code === warehouse_code)?.warehouse_name || warehouse_code
      XLSX.writeFile(wb, `出库明细_${whLabel}_${start_date}_至_${end_date}_${Date.now()}.xlsx`)

      msgEl.innerHTML = ctx.msg(`导出成功！共 ${allBills.length} 条记录。`, true)
    } catch (err) {
      console.error('导出异常:', err)
      msgEl.innerHTML = ctx.msg(`导出失败：${err.message}`, false)
    } finally {
      btn.disabled = false
      btn.innerText = originalText
    }
  }

  document.getElementById('btn-export').onclick = () => {
    const type = document.getElementById('exp-type').value
    if (type === 'summary') {
      doExportSummary()
    } else {
      doExport(null, false)
    }
  }

  document.getElementById('btn-export-admin').onclick = () => {
    const typeSelect = document.getElementById('exp-type')
    if (typeSelect) {
      typeSelect.value = 'wms'
      const wrap = document.getElementById('multi-select-wrap')
      if (wrap) wrap.style.display = 'none'
    }
    doExport('admin', true)
  }

  let currentPage = 0;
  const pageSize = 50;

  const search = async (page = 0) => {
    currentPage = page;
    const resultBox = document.getElementById('query-result-box')
    if (!resultBox) return
    
    resultBox.innerHTML = `
      <table>
        <tr><th>ID</th><th>来源单号</th><th>类型</th><th>厂编</th><th>厂商名称</th><th>仓库</th><th>商品</th><th>数量</th><th>已导出</th><th>时间</th><th>操作</th></tr>
        <tbody id="b-body"><tr><td colspan="11" style="text-align:center;color:#999;">加载中...</td></tr></tbody>
      </table>`
    
    const kw = document.getElementById('b-search').value.trim()
    const wh = document.getElementById('b-wh').value
    const ex = document.getElementById('b-exported').value

    let countQuery = ctx.supabase.from('bill_order').select('*', { count: 'exact', head: true })
      .neq('bill_type', '无单预约')
    if (kw) countQuery = countQuery.or(`vendor_code.ilike.%${kw}%,source_no.ilike.%${kw}%,product_code.ilike.%${kw}%`)
    if (wh) countQuery = countQuery.eq('warehouse_code', wh)
    if (ex === '0') countQuery = countQuery.eq('exported', false)
    if (ex === '1') countQuery = countQuery.eq('exported', true)
    
    const { count, error: countErr } = await countQuery
    if (countErr) {
      alert('查询总数失败：' + countErr.message)
      return
    }

    let q = ctx.supabase.from('bill_order').select('*').neq('bill_type', '无单预约')
    if (kw) q = q.or(`vendor_code.ilike.%${kw}%,source_no.ilike.%${kw}%,product_code.ilike.%${kw}%`)
    if (wh) q = q.eq('warehouse_code', wh)
    if (ex === '0') q = q.eq('exported', false)
    if (ex === '1') q = q.eq('exported', true)
    
    const from = currentPage * pageSize
    const to = from + pageSize - 1
    q = q.order('id', { ascending: false }).range(from, to)
    
    const { data, error } = await q
    if (error) {
       alert('查询失败：' + error.message)
       return
    }

    const bBody = document.getElementById('b-body')
    if (!bBody) return 

    bBody.innerHTML = (data||[]).map(b => `<tr>
      <td>${b.id}</td><td>${b.source_no||''}</td><td>${b.bill_type||''}</td>
      <td>${b.vendor_code||''}</td><td>${vMap[b.vendor_code] || ''}</td>
      <td>${b.warehouse_name||b.warehouse_code||''}</td>
      <td>${b.product_code||''}</td><td>${b.quantity||''}</td>
      <td>${b.exported ? '是' : '否'}</td>
      <td>${new Date(b.created_at).toLocaleString()}</td>
      <td>
        <button class="small secondary" data-act="edit-bill" data-id="${b.id}">修改</button>
        <button class="small danger" data-act="del-bill" data-id="${b.id}">删除</button>
      </td>
    </tr>`).join('') || '<tr><td colspan="11" style="text-align:center;color:#999;">无匹配数据</td></tr>'

    const totalPages = Math.ceil((count || 0) / pageSize)
    const paginationEl = document.getElementById('bill-pagination')
    if (paginationEl) {
      paginationEl.innerHTML = `
        <span style="font-size:13px;color:#666;">共 ${count || 0} 条记录，第 ${totalPages === 0 ? 0 : currentPage + 1} / ${totalPages} 页</span>
        <button class="secondary small" id="btn-prev" ${currentPage === 0 ? 'disabled' : ''} style="${currentPage === 0 ? 'opacity:0.5;' : ''}">上一页</button>
        <button class="secondary small" id="btn-next" ${currentPage >= totalPages - 1 ? 'disabled' : ''} style="${currentPage >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>
      `
      document.getElementById('btn-prev').onclick = () => { if (currentPage > 0) search(currentPage - 1) }
      document.getElementById('btn-next').onclick = () => { if (currentPage < totalPages - 1) search(currentPage + 1) }
    }

    document.querySelectorAll('#b-body button[data-act]').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.id)
        const b = (data||[]).find(x => x.id === id)
        if (!b) return

        if (btn.dataset.act === 'edit-bill') {
          const panel = document.getElementById('admin-edit-bill-panel')
          panel.innerHTML = `
            <div class="card" style="border:2px solid #1677ff; margin-top:12px;">
              <h2>修改单据 #${id}</h2>
              <div id="ae-bill-msg"></div>
              <div class="row">
                <div><label>商品代码 *</label><input id="ab-product" value="${b.product_code||''}" /></div>
                <div><label>包装规格 *</label><input id="ab-spec" value="${b.spec||''}" /></div>
                <div><label>数量 *</label><input id="ab-qty" type="number" value="${b.quantity||''}" /></div>
              </div>
              <div class="row">
                <div><label>货主代码</label><input id="ab-owner" value="${b.owner_code||''}" /></div>
                <div><label>到货日期</label><input id="ab-arrival" type="date" value="${b.arrival_date||''}" /></div>
                <div><label>到效日期</label><input id="ab-effective" type="date" value="${b.effective_date||''}" /></div>
              </div>
              <div class="row">
                <div style="flex:3;"><label>备注</label><input id="ab-remark" value="${b.remark||''}" /></div>
              </div>
              <button id="btn-save-ab">保存</button>
              <button class="secondary" id="btn-cancel-ab">取消</button>
            </div>`

          document.getElementById('btn-cancel-ab').onclick = () => panel.innerHTML = ''

          document.getElementById('btn-save-ab').onclick = async () => {
            const msgEl = document.getElementById('ae-bill-msg')
            const product = document.getElementById('ab-product').value.trim()
            const spec = document.getElementById('ab-spec').value.trim()
            const qty = Number(document.getElementById('ab-qty').value)

            if (!product || !spec || !qty) {
              return msgEl.innerHTML = ctx.msg('商品、规格、数量为必填', false)
            }

            msgEl.innerHTML = ctx.msg('保存中...', true)

            const patch = {
              product_code: product,
              spec: spec,
              quantity: qty,
              owner_code: document.getElementById('ab-owner').value.trim(),
              arrival_date: document.getElementById('ab-arrival').value || null,
              effective_date: document.getElementById('ab-effective').value || null,
              remark: document.getElementById('ab-remark').value.trim()
            }

            const { error } = await ctx.supabase.from('bill_order').update(patch).eq('id', id)

            if (error) {
              msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false)
              return
            }

            await logOp('update_bill', '修改单据 ' + id)
            panel.innerHTML = ''
            await search(currentPage)
          }
        }

        if (btn.dataset.act === 'del-bill') {
          if (!confirm(`确定删除单据 #${id} 吗？此操作不可撤销！`)) return
          btn.disabled = true
          btn.innerText = '删除中...'

          ;(async () => {
            try {
              const { data: { session } } = await ctx.supabase.auth.getSession()
              const res = await safeFetch(`/functions/v1/delete-bill`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${session?.access_token}`
                },
                body: JSON.stringify({ bill_id: id })
              })
              const text = await res.text()
              if (!res.ok) {
                alert('删除失败！错误信息：' + text)
                btn.disabled = false
                btn.innerText = '删除'
                return
              }
              await logOp('delete_bill', '删除单据 ' + id)
              alert('已成功删除')
              await search(currentPage)
            } catch (err) {
              alert('网络异常：' + err.message)
              btn.disabled = false
              btn.innerText = '删除'
            }
          })()
        }
      }
    })
  }
  
  document.getElementById('btn-b-search').onclick = () => search(0)
  
  document.getElementById('btn-stat').onclick = async () => {
    const start = document.getElementById('stat-start').value
    const end = document.getElementById('stat-end').value
    if (!start || !end) return alert('请选择完整的开始和结束日期')

    const btn = document.getElementById('btn-stat')
    const displayBox = document.getElementById('stat-result-display')
    const originalText = btn.innerText
    btn.innerText = '统计中...'
    btn.disabled = true
    displayBox.innerHTML = '<span style="color:#999;font-size:13px;">计算中...</span>'

    const { data, error } = await ctx.supabase.from('bill_order')
      .select('bill_type, spec, quantity')
      .gte('created_at', start + 'T00:00:00+08:00')
      .lte('created_at', end + 'T23:59:59+08:00')

    btn.innerText = originalText
    btn.disabled = false

    if (error) {
      displayBox.innerHTML = `<span style="color:#cf1322;font-size:13px;">${ctx.translateError(error.message)}</span>`
      return
    }
    if (!data || !data.length) {
      displayBox.innerHTML = '<span style="color:#999;font-size:13px;">该区间无数据</span>'
      return
    }

    let totalIn = 0
    let totalOut = 0
    data.forEach(b => {
      const isIn = b.bill_type.includes('入库')
      const multiplier = Number(String(b.spec || '1').split('*').pop()) || 1
      const boxes = Math.round(b.quantity / multiplier)
      if (isIn) totalIn += boxes
      else totalOut += boxes
    })

    displayBox.innerHTML = `
      <div style="display:flex; gap:32px; align-items:center;">
        <div>
          <span style="color:#666;font-size:13px;">入库总量：</span>
          <span style="color:#1677ff;font-weight:bold;font-size:18px;">${totalIn}</span>
          <span style="color:#1677ff;font-size:13px;font-weight:bold;">箱</span>
        </div>
        <div>
          <span style="color:#666;font-size:13px;">出库总量：</span>
          <span style="color:#d46b08;font-weight:bold;font-size:18px;">${totalOut}</span>
          <span style="color:#d46b08;font-size:13px;font-weight:bold;">箱</span>
        </div>
      </div>
    `
  }

  search(0)
}

// ================= 2.5 财务对账 =================
async function renderBillingAdmin(v) {
  if (!isSuper()) return v.innerHTML = ctx.msg('仅超级管理员可操作财务对账', false)

  const { data: cfg } = await ctx.supabase.from('system_config').select('config_value').eq('config_key', 'billing_rates_config').maybeSingle()
  let currentCfg = {
    rates: { dsp_east: 10, dsp_west: 15, dsp_nm: 15, transit: 7, storage: 3.5, operation: 1.5, unloading: 0.3 },
    taxes: { transport: 0.09, storage: 0.06, unloading: 0.06 }
  }
  if (cfg?.config_value) { try { currentCfg = JSON.parse(cfg.config_value) } catch(e) {} }

  const { data: whRows } = await ctx.supabase.from('warehouse').select('warehouse_code, warehouse_name')
  const whName = new Map((whRows || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))

  v.innerHTML = `
    <div class="card" style="box-shadow:none; padding:16px; margin-bottom:16px;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <h2 style="margin:0;">财务对账中心</h2>
        <button class="secondary small" id="btn-toggle-rate-cfg" style="background:#f6ffed; border-color:#b7eb8f; color:#389e0d;">⚙️ 展开/收起费率配置</button>
      </div>

      <div id="rate-config-box" style="display:none; background:#fafafa; padding:16px; border-radius:8px; border:1px solid #eee; margin-bottom:16px;">
        <h3 style="font-size:15px; margin-bottom:12px; color:#1677ff;">基础计费标准（元）</h3>
        <div class="row" style="margin-bottom:16px;">
          <div><label>DSP省内(箱)</label><input type="number" id="rate-east" value="${currentCfg.rates.dsp_east}" step="0.1" /></div>
          <div><label>DSP省外(箱)</label><input type="number" id="rate-west" value="${currentCfg.rates.dsp_west}" step="0.1" /></div>
          <div><label>内蒙古(箱)</label><input type="number" id="rate-nm" value="${currentCfg.rates.dsp_nm}" step="0.1" /></div>
          <div><label>干线代送(箱)</label><input type="number" id="rate-transit" value="${currentCfg.rates.transit}" step="0.1" /></div>
        </div>
        <div class="row" style="margin-bottom:16px;">
          <div><label>仓储费(板/天)</label><input type="number" id="rate-storage" value="${currentCfg.rates.storage}" step="0.1" /></div>
          <div><label>操作费(箱)</label><input type="number" id="rate-operation" value="${currentCfg.rates.operation}" step="0.1" /></div>
          <div><label>装卸费(箱)</label><input type="number" id="rate-unloading" value="${currentCfg.rates.unloading}" step="0.1" /></div>
        </div>
        <h3 style="font-size:15px; margin-bottom:12px; color:#1677ff;">各项税率（小数）</h3>
        <div class="row" style="margin-bottom:16px;">
          <div><label>运输类</label><input type="number" id="tax-transport" value="${currentCfg.taxes.transport}" step="0.01" /></div>
          <div><label>储存类</label><input type="number" id="tax-storage" value="${currentCfg.taxes.storage}" step="0.01" /></div>
          <div><label>装卸类</label><input type="number" id="tax-unloading" value="${currentCfg.taxes.unloading}" step="0.01" /></div>
        </div>
        <button id="btn-save-rates" style="width:150px; background:#1677ff; color:#fff;">保存配置</button>
        <span id="rate-save-msg" style="margin-left:12px; font-size:13px; color:#389e0d;"></span>
      </div>

      <div style="background:#f8f9fa; padding:20px; border-radius:8px; border:1px solid #eee; margin-bottom:16px;">
        <div style="display:flex; gap:12px; margin-bottom:12px; align-items:center; flex-wrap:wrap;">
          <select id="bill-wh" style="padding:8px; border-radius:4px; border:1px solid #d9d9d9;">
            <option value="济南冻仓">济南冻仓 (默认)</option>
            <option value="西安冻仓">西安冻仓 (默认)</option>
          </select>
          <input type="month" id="bill-month" style="padding:6px; border-radius:4px; border:1px solid #d9d9d9; margin-left:auto;" />
        </div>
        <div style="border: 2px dashed #91caff; background: #f0f7ff; padding: 20px; text-align: center; border-radius: 8px;">
          <div style="margin-bottom:12px; display:flex; justify-content:center; gap:12px; align-items:center;">
             <select id="single-upload-type" style="padding:6px; border-radius:4px; border:1px solid #d9d9d9;">
                <option value="">👉 默认：全量解析（传大表）</option>
                <option value="unloading">📦 单独更新：装卸</option>
                <option value="operation">📦 单独更新：操作费</option>
                <option value="storage">📦 单独更新：储存清单</option>
                <option value="transit">📦 单独更新：西安干线</option>
                <option value="dsp">📦 单独更新：DSP</option>
                <option value="gift">📦 单独更新：赠品专柜</option>
                <option value="return">📦 单独更新：退货</option>
             </select>
          </div>
          <input type="file" id="bill-file" accept=".xlsx, .xls" style="display:none;" multiple onchange="window.handleBillingUpload(event)" />
          <label for="bill-file" style="cursor:pointer; color:#1677ff; font-weight:bold; font-size:16px;">📁 点击上传 Excel（支持多选）</label>
        </div>
        <div id="billing-msg" style="margin-top:12px; color:#1677ff; font-size:13px; line-height: 1.8;"></div>
      </div>
      
      <div id="billing-list-box" style="display:none;">
        <div id="billing-stats" style="display:flex; gap:16px; margin-bottom:16px;"></div>
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <h3 style="font-size:16px; margin:0;">已导入账单列表</h3>
          <input id="bill-search" placeholder="搜索厂编/厂商名称" style="width:250px; margin:0; padding:6px 12px;" />
        </div>
        <div class="scroll" style="max-height: 500px;">
          <table id="billing-table">
            <thead>
              <tr>
                <th>厂编</th><th>厂商名称</th><th>仓别</th>
                <th style="text-align:right;">未税总额(元)</th><th style="text-align:right;">含税总额(元)</th>
                <th>状态</th><th>操作</th>
              </tr>
            </thead>
            <tbody id="billing-list-body"></tbody>
          </table>
        </div>
        <div id="billing-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;"></div>
      </div>
      
      <div id="admin-billing-preview" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,.5); z-index:9999; padding:40px; overflow-y:auto;">
        <div style="background:#fff; border-radius:8px; max-width:1100px; margin:0 auto; padding:24px; position:relative;">
          <button id="btn-close-preview" style="position:absolute; top:16px; right:16px; background:#ff4d4f; color:#fff; border:none; border-radius:4px; padding:4px 12px; cursor:pointer;">关闭</button>
          <div id="admin-preview-content"></div>
        </div>
      </div>
    </div>
  `

  document.getElementById('btn-toggle-rate-cfg').onclick = () => {
    const box = document.getElementById('rate-config-box')
    box.style.display = box.style.display === 'none' ? 'block' : 'none'
  }

  document.getElementById('btn-save-rates').onclick = async () => {
    const msg = document.getElementById('rate-save-msg')
    msg.innerText = '保存中...'; msg.style.color = '#1677ff'
    const newCfg = {
      rates: {
        dsp_east: Number(document.getElementById('rate-east').value), dsp_west: Number(document.getElementById('rate-west').value),
        dsp_nm: Number(document.getElementById('rate-nm').value), transit: Number(document.getElementById('rate-transit').value),
        storage: Number(document.getElementById('rate-storage').value), operation: Number(document.getElementById('rate-operation').value),
        unloading: Number(document.getElementById('rate-unloading').value)
      },
      taxes: {
        transport: Number(document.getElementById('tax-transport').value), storage: Number(document.getElementById('tax-storage').value),
        unloading: Number(document.getElementById('tax-unloading').value)
      }
    }
    const { error } = await ctx.supabase.from('system_config').upsert({
      config_key: 'billing_rates_config', config_value: JSON.stringify(newCfg), updated_by: ctx.operatorName
    }, { onConflict: 'config_key' })
    if (error) { msg.innerText = '保存失败'; msg.style.color = '#cf1322' }
    else { msg.innerText = '✅ 保存成功'; msg.style.color = '#389e0d'; setTimeout(() => msg.innerText = '', 3000) }
  }

  window.handleBillingUpload = async (e) => {
    const files = Array.from(e.target.files)
    const month = document.getElementById('bill-month').value
    const defaultWh = document.getElementById('bill-wh').value
    const msgEl = document.getElementById('billing-msg')
    const singleType = document.getElementById('single-upload-type')?.value || ''

    if (files.length === 0 || !month) return alert('请选择文件并填写月份')

    msgEl.innerHTML = `<span style="color:#1677ff;">开始处理文件，请稍候...</span>`
    let allPayloads = []

    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      let currentWh = defaultWh
      if (file.name.includes('济南')) currentWh = '济南冻仓'
      else if (file.name.includes('西安')) currentWh = '西安冻仓'

      try {
        const buf = await file.arrayBuffer()
        const wb = XLSX.read(buf)
        
        // --- 单表补充模式 ---
        if (singleType) {
          const targetSheet = wb.SheetNames[0]
          const ws = wb.Sheets[targetSheet]
          const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false })
          
          const vendorCodes = new Set()
          rows.forEach(row => {
            row.forEach(cell => {
              let val = (cell && typeof cell === 'object') ? (cell.v || cell.w || '') : cell
              val = String(val).trim().replace(/\s/g, '').replace(/^'/, '')
              if (/^\d{5,}$/.test(val)) vendorCodes.add(val)
            })
          })
          
          if (vendorCodes.size === 0) throw new Error('未找到有效厂编')
          
          const { data: existData } = await ctx.supabase.from('vendor_billings')
            .select('*').eq('bill_month', month).eq('warehouse_code', currentWh).in('vendor_code', Array.from(vendorCodes))
            
          const existMap = new Map((existData || []).map(d => [d.vendor_code, d]))
          
          vendorCodes.forEach(code => {
            const dbRecord = existMap.get(code) || {
              bill_month: month, warehouse_code: currentWh, vendor_code: code,
              vendor_name: '', total_amount_untax: 0, total_amount_tax: 0,
              summary_data: {}, details_data: { unloading: null, operation: null, storage: null, transit: null, dsp: null, gift: null, return: null }, status: 'pending'
            }
            if (!dbRecord.details_data) dbRecord.details_data = { unloading: null, operation: null, storage: null, transit: null, dsp: null, gift: null, return: null }
            
            const headers = rows.slice(0, 3).map(r => r.map(c => (c && typeof c === 'object') ? (c.v || c.w || '') : c))
            const dataRows = rows.filter(r => r.some(c => {
              let val = (c && typeof c === 'object') ? (c.v || c.w || '') : c
              return String(val).trim().replace(/\s/g, '').replace(/^'/, '') === code
            }))
            
            dbRecord.details_data[singleType] = { headers, rows: dataRows.map(r => r.map(c => (c && typeof c === 'object') ? (c.v || c.w || '') : c)) }
            allPayloads.push(dbRecord)
          })
        } else {
          // --- 全量解析大表 ---
          let targetWs = null
          for (let sheetName of wb.SheetNames) {
            if (sheetName.includes('总表') || sheetName.includes('汇总')) { targetWs = wb.Sheets[sheetName]; break; }
          }
          if (!targetWs) throw new Error('未找到总表')

          const rawRows = XLSX.utils.sheet_to_json(targetWs, { header: 1, defval: '' })
          let headerRowIndex = -1, dataStartIndex = -1
          for (let r = 0; r < rawRows.length; r++) {
            if (rawRows[r] && rawRows[r].some(cell => String(cell).trim() === '厂编')) { headerRowIndex = r; break; }
          }
          if (headerRowIndex === -1) throw new Error('总表未找到「厂编」表头')

          for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
            if (rawRows[r] && /^\d+$/.test(String(rawRows[r][1] || '').trim())) { dataStartIndex = r; break; }
          }

          const vendorMap = new Map()
          const initDetails = () => ({ unloading: null, operation: null, storage: null, transit: null, dsp: null, gift: null, return: null })
          
          for (let r = dataStartIndex; r < rawRows.length; r++) {
            const row = rawRows[r]
            const codeRaw = row[1]
            if (!codeRaw) continue
            const code = String(codeRaw).trim()
            if (!/^\d+$/.test(code)) continue 

            const getVal = (idx) => idx >= 0 && row[idx] ? Number(row[idx]) || 0 : 0
            const summary = {
              unloading: getVal(8), storage: getVal(10), operation: getVal(11),
              transit: getVal(15), dsp_east: getVal(16), dsp_west: getVal(17), dsp_nm: getVal(18)
            }

            const r_rates = currentCfg.rates, r_taxes = currentCfg.taxes
            let untax = 0
            untax += (summary.dsp_east * r_rates.dsp_east) + (summary.dsp_west * r_rates.dsp_west) + (summary.dsp_nm * r_rates.dsp_nm) + (summary.transit * r_rates.transit)
            untax += (summary.storage * r_rates.storage) + (summary.operation * r_rates.operation)
            untax += (summary.unloading * r_rates.unloading)
            
            let tax = (summary.dsp_east * r_rates.dsp_east * r_taxes.transport) + (summary.dsp_west * r_rates.dsp_west * r_taxes.transport) + (summary.dsp_nm * r_rates.dsp_nm * r_taxes.transport) + (summary.transit * r_rates.transit * r_taxes.transport)
            tax += (summary.storage * r_rates.storage * r_taxes.storage) + (summary.operation * r_rates.operation * r_taxes.storage)
            tax += (summary.unloading * r_rates.unloading * r_taxes.unloading)

            vendorMap.set(code, {
              bill_month: month, warehouse_code: currentWh, vendor_code: code,
              vendor_name: String(row[2] || ''), 
              total_amount_untax: Number(untax.toFixed(2)),
              total_amount_tax: Number((untax + tax).toFixed(2)),
              summary_data: summary, details_data: initDetails(), status: 'pending'
            })
          }

          // ★ 终极铁律：绝对只认准“厂商编码”列
          wb.SheetNames.forEach(sheetName => {
            if (sheetName.includes('总表') || sheetName.includes('汇总') || sheetName.includes('结算单')) return
            
            let dataKey = null
            if (sheetName.includes('装卸')) dataKey = 'unloading'
            else if (sheetName.includes('操作') || sheetName.includes('增值')) dataKey = 'operation'
            else if (sheetName.includes('储存') || sheetName.includes('仓储')) dataKey = 'storage'
            else if (sheetName.includes('干线')) dataKey = 'transit'
            else if (sheetName.includes('DSP') || sheetName.includes('配送')) dataKey = 'dsp'
            else if (sheetName.includes('赠品') || sheetName.includes('专柜')) dataKey = 'gift'
            else if (sheetName.includes('退货')) dataKey = 'return'
            else return

            const ws = wb.Sheets[sheetName]
            const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false })
            if (rows.length === 0) return

            // 1. 寻找“厂商编码”所在的表头行
            let codeColIdx = -1
            let headerRowIdx = -1
            
            for (let r = 0; r < Math.min(15, rows.length); r++) {
               const row = rows[r]
               if (!row) continue
               for (let c = 0; c < row.length; c++) {
                 if (String(row[c] || '').trim() === '厂商编码') {
                   codeColIdx = c; headerRowIdx = r; break
                 }
               }
               if (codeColIdx !== -1) break
            }

            // 2. 智能截取表头（只截取到真正的表头行为止）
            const actualHeaders = rows.slice(0, headerRowIdx + 1).map(r => r.map(cell => (cell && typeof cell === 'object') ? (cell.v || cell.w || '') : cell))
            
            vendorMap.forEach(v => {
              if (!v.details_data[dataKey]) v.details_data[dataKey] = { headers: actualHeaders, rows: [] }
            })

            // 3. 提取数据
            if (codeColIdx !== -1) {
              let count = 0
              // 数据必须从表头行的下一行开始
              for (let r = headerRowIdx + 1; r < rows.length; r++) {
                const row = rows[r]
                if (!row || row.length === 0) continue
                
                let rawCode = String(row[codeColIdx] || '').trim()
                let codeVal = rawCode
                
                // 清洗带括号的厂编，如 "[213985]山东大汇..." 提取出 213985
                const bracketMatch = rawCode.match(/^\[(\d+)\]/)
                if (bracketMatch) {
                  codeVal = bracketMatch[1]
                } else {
                  codeVal = rawCode.replace(/\s/g, '').replace(/^'/, '')
                }
                
                if (vendorMap.has(codeVal)) {
                  const cleanRow = row.map(cell => (cell && typeof cell === 'object') ? (cell.v || cell.w || '') : cell)
                  vendorMap.get(codeVal).details_data[dataKey].rows.push(cleanRow)
                  count++
                }
              }
              console.log(`[精准表头] ${sheetName} 表，表头锁定在第 ${headerRowIdx + 1} 行，抓取数据 ${count} 行`)
            } else {
              const fallbackHeaders = rows.slice(0, 1).map(r => r.map(cell => (cell && typeof cell === 'object') ? (cell.v || cell.w || '') : cell))
              vendorMap.forEach(v => {
                if (!v.details_data[dataKey]) v.details_data[dataKey] = { headers: fallbackHeaders, rows: [] }
              })
              console.warn(`[精准表头] ${sheetName} 表未找到“厂商编码”列，已跳过`)
            }
          })

          allPayloads = allPayloads.concat(Array.from(vendorMap.values()))
        }
      } catch (err) { 
        console.error(err)
        msgEl.innerHTML += `<br><span style="color:#cf1322;">文件 ${file.name} 解析失败：${err.message}</span>`
      }
    }

    if (allPayloads.length === 0) return msgEl.innerHTML += `<br><br><span style="color:#cf1322;">❌ 全部文件解析失败。</span>`

    try {
      const { error } = await ctx.supabase.from('vendor_billings').upsert(allPayloads, { onConflict: 'bill_month,warehouse_code,vendor_code' })
      if (error) throw error
      msgEl.innerHTML += `<br><br><span style="color:#389e0d; font-weight:bold;">✅ 导入成功！共更新了 ${allPayloads.length} 家厂商。</span>`
      e.target.value = ''; loadBillingList(month)
    } catch (err) {
      msgEl.innerHTML += `<br><br><span style="color:#cf1322;">❌ 写入失败：${err.message}</span>`
    }
  }

  let globalBillingData = [], currentPage = 0, pageSize = 20, searchKw = ''

  window.loadBillingList = async (month) => {
    const box = document.getElementById('billing-list-box')
    if (!month) { box.style.display = 'none'; return }
    box.style.display = 'block'
    const { data, error } = await ctx.supabase.from('vendor_billings').select('*').eq('bill_month', month).order('warehouse_code').order('vendor_code')
    if (error) return alert('加载失败：' + error.message)
    globalBillingData = data || []
    currentPage = 0
    renderStats()
    renderList()
  }

  const renderStats = () => {
    let total = globalBillingData.length
    let confirmed = globalBillingData.filter(r => r.status === 'confirmed').length
    let sumUntax = globalBillingData.reduce((s, r) => s + Number(r.total_amount_untax || 0), 0)
    let sumTax = globalBillingData.reduce((s, r) => s + Number(r.total_amount_tax || 0), 0)

    document.getElementById('billing-stats').innerHTML = `
      <div style="flex:1; background:#e6f4ff; padding:12px; border-radius:8px; text-align:center;"><div style="font-size:12px; color:#1677ff;">厂商总数</div><div style="font-size:20px; font-weight:bold; color:#1677ff;">${total}</div></div>
      <div style="flex:1; background:#f6ffed; padding:12px; border-radius:8px; text-align:center;"><div style="font-size:12px; color:#389e0d;">已确认 / 未确认</div><div style="font-size:20px; font-weight:bold; color:#389e0d;">${confirmed} / ${total - confirmed}</div></div>
      <div style="flex:1.5; background:#fff7e6; padding:12px; border-radius:8px; text-align:center;"><div style="font-size:12px; color:#d46b08;">未税总计</div><div style="font-size:20px; font-weight:bold; color:#d46b08;">¥ ${sumUntax.toFixed(2)}</div></div>
      <div style="flex:1.5; background:#fff1f0; padding:12px; border-radius:8px; text-align:center;"><div style="font-size:12px; color:#cf1322;">含税总计</div><div style="font-size:20px; font-weight:bold; color:#cf1322;">¥ ${sumTax.toFixed(2)}</div></div>
    `
  }

  const renderList = () => {
    const kw = searchKw.toLowerCase()
    const filtered = globalBillingData.filter(r => (r.vendor_code || '').includes(kw) || (r.vendor_name || '').toLowerCase().includes(kw))
    const totalPages = Math.ceil(filtered.length / pageSize)
    if (currentPage >= totalPages) currentPage = totalPages > 0 ? totalPages - 1 : 0
    const pageData = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

    document.getElementById('billing-list-body').innerHTML = pageData.map(r => `<tr>
      <td>${r.vendor_code}</td><td>${r.vendor_name || ''}</td><td>${whName.get(r.warehouse_code) || r.warehouse_code}</td>
      <td style="text-align:right; color:#d46b08;">¥ ${Number(r.total_amount_untax || 0).toFixed(2)}</td>
      <td style="text-align:right; color:#cf1322; font-weight:bold;">¥ ${Number(r.total_amount_tax || 0).toFixed(2)}</td>
      <td>${r.status === 'confirmed' ? '<span style="color:#389e0d;">✅ 已确认</span>' : '<span style="color:#d46b08;">⏳ 待确认</span>'}</td>
      <td><button class="small secondary" onclick="window.previewAdminBilling('${r.vendor_code}')">查看</button></td>
    </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;color:#999;">无匹配数据</td></tr>'

    document.getElementById('billing-pagination').innerHTML = `
      <span style="font-size:13px;color:#666;">共 ${filtered.length} 条记录，第 ${currentPage + 1} / ${totalPages || 1} 页</span>
      <button class="secondary small" ${currentPage === 0 ? 'disabled' : ''} onclick="window.changeBillPage(-1)">上一页</button>
      <button class="secondary small" ${currentPage >= totalPages - 1 ? 'disabled' : ''} onclick="window.changeBillPage(1)">下一页</button>
    `
  }

  window.changeBillPage = (delta) => { currentPage += delta; renderList() }
  document.getElementById('bill-search').oninput = (e) => { searchKw = e.target.value.trim(); currentPage = 0; renderList() }

  window.previewAdminBilling = (vendorCode) => {
    const bill = globalBillingData.find(b => b.vendor_code === vendorCode)
    if (!bill) return
    const previewBox = document.getElementById('admin-billing-preview'), contentBox = document.getElementById('admin-preview-content')
    const rates = currentCfg.rates, taxes = currentCfg.taxes
    const details = []
    const addDetail = (c, i, q, r, u, t, qu = u) => { const qq=Number(q)||0; details.push({ c, i, q: qq, r, u, qu, untaxed: qq*r, tax: qq*r*t, total: qq*r*(1+t), t }) }

    const sData = bill.summary_data || {}
    addDetail('运输', 'DSP省内(中/东区)', sData.dsp_east, rates.dsp_east, '箱', taxes.transport)
    addDetail('运输', 'DSP省外(西/西南)', sData.dsp_west, rates.dsp_west, '箱', taxes.transport)
    addDetail('运输', 'DSP省外(内蒙古)', sData.dsp_nm, rates.dsp_nm, '箱', taxes.transport)
    addDetail('运输', '干线代送', sData.transit, rates.transit, '箱', taxes.transport)
    addDetail('储存', '仓储费', sData.storage, rates.storage, '板/天', taxes.storage, '板')
    addDetail('储存', '操作费', sData.operation, rates.operation, '箱', taxes.storage)
    addDetail('装卸', '装卸费', sData.unloading, rates.unloading, '箱', taxes.unloading)

    contentBox.innerHTML = `
      <h2 style="margin-bottom:20px;">账单预览 - ${bill.vendor_name} (${bill.vendor_code})</h2>
      <div style="display:flex; gap:16px; margin-bottom:20px;">
        <div style="flex:1; background:#f8f9fa; padding:16px; border-radius:8px;"><div style="font-size:13px;color:#666;">月份</div><div style="font-size:16px;font-weight:bold;">${bill.bill_month}</div></div>
        <div style="flex:1; background:#f8f9fa; padding:16px; border-radius:8px;"><div style="font-size:13px;color:#666;">仓库</div><div style="font-size:16px;font-weight:bold;">${whName.get(bill.warehouse_code) || bill.warehouse_code}</div></div>
        <div style="flex:1; background:#f8f9fa; padding:16px; border-radius:8px;"><div style="font-size:13px;color:#666;">未税总额</div><div style="font-size:20px;color:#d46b08;font-weight:bold;">¥ ${Number(bill.total_amount_untax||0).toFixed(2)}</div></div>
        <div style="flex:1; background:#f8f9fa; padding:16px; border-radius:8px;"><div style="font-size:13px;color:#666;">含税总额</div><div style="font-size:20px;color:#cf1322;font-weight:bold;">¥ ${Number(bill.total_amount_tax||0).toFixed(2)}</div></div>
      </div>
      <table style="margin-bottom:24px;">
        <thead style="background:#fafafa;"><tr><th>大类</th><th>项目</th><th>发生量</th><th>计费标准</th><th>税率</th><th style="text-align:right;">未税</th><th style="text-align:right;">税额</th><th style="text-align:right;">含税</th></tr></thead>
        <tbody>
          ${details.map(d => `<tr>
            <td>${d.c}</td><td>${d.i}</td><td>${d.q} ${d.qu}</td><td>${d.r} 元/${d.u}</td><td>${(d.t * 100).toFixed(0)}%</td>
            <td style="text-align:right;">${d.untaxed.toFixed(2)}</td><td style="text-align:right;">${d.tax.toFixed(2)}</td><td style="text-align:right;color:#cf1322;font-weight:bold;">${d.total.toFixed(2)}</td>
          </tr>`).join('')}
        </tbody>
      </table>
      <div style="text-align:right;">
        <button class="secondary" onclick="window.downloadAdminBillExcel('${vendorCode}')">📥 下载完整对账单</button>
      </div>
    `
    previewBox.style.display = 'block'
  }

  document.getElementById('btn-close-preview').onclick = () => { document.getElementById('admin-billing-preview').style.display = 'none' }

  window.downloadAdminBillExcel = (vendorCode) => {
    const bill = globalBillingData.find(b => b.vendor_code === vendorCode)
    if (!bill) return

    const rates = currentCfg.rates, taxes = currentCfg.taxes
    const details = []
    const addDetail = (c, i, q, r, u, t, qu = u) => { const qq=Number(q)||0; details.push({ category: c, item: i, qty: qq, rate: r, unit: u, qtyUnit: qu, untaxed: qq*r, tax: qq*r*t, total: qq*r*(1+t), taxRate: t }) }

    const sData = bill.summary_data || {}
    addDetail('运输', 'DSP省内(中/东区)', sData.dsp_east, rates.dsp_east, '箱', taxes.transport)
    addDetail('运输', 'DSP省外(西/西南)', sData.dsp_west, rates.dsp_west, '箱', taxes.transport)
    addDetail('运输', 'DSP省外(内蒙古)', sData.dsp_nm, rates.dsp_nm, '箱', taxes.transport)
    addDetail('运输', '干线代送', sData.transit, rates.transit, '箱', taxes.transport)
    addDetail('储存', '仓储费', sData.storage, rates.storage, '板/天', taxes.storage, '板')
    addDetail('储存', '操作费', sData.operation, rates.operation, '箱', taxes.storage)
    addDetail('装卸', '装卸费', sData.unloading, rates.unloading, '箱', taxes.unloading)

    const wb = XLSX.utils.book_new()
    
    const dspEastQty = details.find(d => d.item.includes('DSP省内'))?.qty || 0
    const dspWestQty = details.find(d => d.item.includes('DSP省外(西/西南)'))?.qty || 0
    const dspNmQty = details.find(d => d.item.includes('DSP省外(内蒙古)'))?.qty || 0
    const transitQty = details.find(d => d.item.includes('干线代送'))?.qty || 0
    const storageQty = details.find(d => d.item === '仓储费')?.qty || 0
    const operationQty = details.find(d => d.item === '操作费')?.qty || 0
    const unloadingQty = details.find(d => d.item === '装卸费')?.qty || 0

    const dspEastUntax = dspEastQty * rates.dsp_east
    const dspWestUntax = dspWestQty * rates.dsp_west
    const dspNmUntax = dspNmQty * rates.dsp_nm
    const transitUntax = transitQty * rates.transit
    const transportUntax = dspEastUntax + dspWestUntax + dspNmUntax + transitUntax

    const storageUntax = storageQty * rates.storage
    const operationUntax = operationQty * rates.operation
    const storageTotalUntax = storageUntax + operationUntax

    const unloadingUntax = unloadingQty * rates.unloading

    const totalUntaxed = transportUntax + storageTotalUntax + unloadingUntax
    const transportTax = transportUntax * taxes.transport
    const storageTax = storageTotalUntax * taxes.storage
    const unloadingTax = unloadingUntax * taxes.unloading
    const totalTax = transportTax + storageTax + unloadingTax
    const totalTaxed = totalUntaxed + totalTax

    const aoa = [
      ['厂编/厂名', bill.vendor_code, bill.vendor_name, '', '', '', `应收账款确认单 (${whName.get(bill.warehouse_code) || bill.warehouse_code})`, '', ''],
      ['大润发开户行：', '', '', '', '', '大润发账号：', '', '', ''],
      ['结算日期：', `${bill.bill_month}`, '', '', '', '制表人：', '', '', ''],
      [], 
      ['', '运费', '', '', '', '', '', '', ''], 
      ['名称', '', '仓别', '计费科目', '单位', '计费标准', '发生量', '计费量', '未税费用'],
      ['运输', 'DSP省内', '中区、东区', '配送费', '元/箱', rates.dsp_east, dspEastQty || '-', dspEastQty || '-', dspEastUntax || '-'],
      ['', 'DSP省外', '西区、西南区', '配送费', '元/箱', rates.dsp_west, dspWestQty || '-', dspWestQty || '-', dspWestUntax || '-'],
      ['', 'DSP省外', '内蒙古', '配送费', '元/箱', rates.dsp_nm, dspNmQty || '-', dspNmQty || '-', dspNmUntax || '-'],
      ['', '退货', '退货', '配送费', '元/箱', 10, '-', '-', '-'],
      ['', '赠品', '赠品代送', '配送费', '元/箱', 10, '-', '-', '-'],
      ['', '干线代送', '济南仓至西安仓', '配送费', '元/箱', rates.transit, transitQty || '-', transitQty || '-', transitUntax || '-'],
      ['小计', '', '', '运费', '', '', '', '', transportUntax || '-'],
      
      ['', '储存', '', '', '', '', '', '', ''],
      ['名称', '', '仓别', '计费科目', '单位', '计费标准', '发生量', '计费量', '费用'],
      ['增值', '存储费', '济南冻仓', '仓储费', '元/板/天', rates.storage, storageQty || '-', storageQty || '-', storageUntax || '-'],
      ['增值', '操作费', '济南冻仓', '操作费', '元/箱', rates.operation, operationQty || '-', operationQty || '-', operationUntax || '-'],
      ['退货', '存储费', '济南冻仓', '退货仓储费', '元/板/天', 3.5, '-', '-', '-'],
      ['小计', '', '', '仓储费', '', '', '', '', storageTotalUntax || '-'],

      ['', '装卸', '', '', '', '', '', '', ''],
      ['名称', '', '仓别', '计费科目', '单位', '计费标准', '发生量', '计费量', '费用'],
      ['增值', '', '济南冻仓', '装卸', '装卸费用：箱/元', rates.unloading, unloadingQty || '-', unloadingQty || '-', unloadingUntax || '-'],
      ['小计', '', '', '增值', '', '', '', '', unloadingUntax || '-'],
      
      [],
      ['发票注意事项：', '备注', '', '', '', '', '', '', ''],
      ['分类', '', '税额', '未税', '税额', '含税', '', '', ''],
      ['运费', '', taxes.transport, transportUntax || '-', transportTax || '-', (transportUntax + transportTax) || '-', '', '确认人：', ''],
      ['储存', '', taxes.storage, storageTotalUntax || '-', storageTax || '-', (storageTotalUntax + storageTax) || '-', '', '审核人：', ''],
      ['装卸', '', taxes.unloading, unloadingUntax || '-', unloadingTax || '-', (unloadingUntax + unloadingTax) || '-', '', '', ''],
      ['合计', '', '', totalUntaxed || '-', totalTax || '-', totalTaxed || '-', '', '', '']
    ]

    const ws = XLSX.utils.aoa_to_sheet(aoa)
    const range = XLSX.utils.decode_range(ws['!ref'])
    
    const borderStyle = { top: { style: "thin", color: { rgb: "000000" } }, bottom: { style: "thin", color: { rgb: "000000" } }, left: { style: "thin", color: { rgb: "000000" } }, right: { style: "thin", color: { rgb: "000000" } } }
    const bStyle = { font: { bold: true }, border: borderStyle }
    const centerStyle = { alignment: { horizontal: 'center', vertical: 'center' }, border: borderStyle }
    const leftStyle = { alignment: { horizontal: 'left', vertical: 'center' }, border: borderStyle }
    const rightStyle = { alignment: { horizontal: 'right', vertical: 'center' }, border: borderStyle }
    const boldRight = { font: { bold: true }, alignment: { horizontal: 'right', vertical: 'center' }, border: borderStyle }
    
    const titleStyle = { font: { bold: true, sz: 16 }, alignment: { horizontal: 'center', vertical: 'center' } }
    const yellowBg = { fill: { fgColor: { rgb: "FFC000" } }, font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderStyle }
    const greyBg = { fill: { fgColor: { rgb: "EFEFEF" } }, font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center' }, border: borderStyle }
    
    for (let R = range.s.r; R <= range.e.r; ++R) {
      for (let C = range.s.c; C <= range.e.c; ++C) {
        const cellRef = XLSX.utils.encode_cell({ c: C, r: R })
        if (!ws[cellRef]) continue
        
        if (R === 0) { ws[cellRef].s = { font: { sz: 12 } }; continue; }
        if (R === 4 || R === 13 || R === 19) { ws[cellRef].s = yellowBg; continue; }
        if (R === 5 || R === 14 || R === 20 || R === 25) { ws[cellRef].s = greyBg; continue; }
        
        if (R === 12 || R === 18 || R === 22) {
          ws[cellRef].s = (C >= 6) ? boldRight : bStyle
          continue
        }
        
        if (R === 29) {
          ws[cellRef].s = (C >= 3) ? boldRight : bStyle
          continue
        }

        if (R > 5 && R < 24 && R !== 12 && R !== 18 && R !== 13 && R !== 19) {
           if (C >= 5) ws[cellRef].s = rightStyle
           else ws[cellRef].s = centerStyle
        } else {
           ws[cellRef].s = leftStyle
        }
      }
    }

    ws['A1'].s = { font: { bold: true } }
    ws['G1'].s = titleStyle

    ws['!merges'] = [
      { s: { r: 0, c: 6 }, e: { r: 0, c: 8 } }, { s: { r: 1, c: 1 }, e: { r: 1, c: 4 } }, { s: { r: 1, c: 6 }, e: { r: 1, c: 8 } },
      { s: { r: 2, c: 1 }, e: { r: 2, c: 4 } }, { s: { r: 2, c: 6 }, e: { r: 2, c: 8 } }, { s: { r: 4, c: 1 }, e: { r: 4, c: 8 } },
      { s: { r: 5, c: 0 }, e: { r: 5, c: 1 } }, { s: { r: 6, c: 0 }, e: { r: 11, c: 0 } }, { s: { r: 12, c: 0 }, e: { r: 12, c: 2 } }, { s: { r: 12, c: 3 }, e: { r: 12, c: 7 } },
      { s: { r: 13, c: 1 }, e: { r: 13, c: 8 } }, { s: { r: 14, c: 0 }, e: { r: 14, c: 1 } }, { s: { r: 18, c: 0 }, e: { r: 18, c: 2 } }, { s: { r: 18, c: 3 }, e: { r: 18, c: 7 } },
      { s: { r: 19, c: 1 }, e: { r: 19, c: 8 } }, { s: { r: 20, c: 0 }, e: { r: 20, c: 1 } }, { s: { r: 22, c: 0 }, e: { r: 22, c: 2 } }, { s: { r: 22, c: 3 }, e: { r: 22, c: 7 } },
      { s: { r: 24, c: 2 }, e: { r: 24, c: 8 } }, { s: { r: 25, c: 1 }, e: { r: 25, c: 1 } }, { s: { r: 26, c: 6 }, e: { r: 28, c: 6 } }, { s: { r: 26, c: 7 }, e: { r: 28, c: 8 } }
    ]

    ws['!cols'] = [{ wch: 10 }, { wch: 12 }, { wch: 15 }, { wch: 12 }, { wch: 15 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 15 }]
    XLSX.utils.book_append_sheet(wb, ws, '结算单')

    const applyStyleToDetail = (wsDetail, headerRowCount) => {
      if (!wsDetail || !wsDetail['!ref']) return
      const dr = XLSX.utils.decode_range(wsDetail['!ref'])
      const sHeader = { font: { bold: true }, fill: { fgColor: { rgb: "EFEFEF" } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: borderStyle }
      const sText = { alignment: { vertical: 'center' }, border: borderStyle }
      const sNum = { alignment: { horizontal: 'right', vertical: 'center' }, border: borderStyle }

      for (let R = dr.s.r; R <= dr.e.r; ++R) {
        for (let C = dr.s.c; C <= dr.e.c; ++C) {
          const cellRef = XLSX.utils.encode_cell({ c: C, r: R })
          if (!wsDetail[cellRef]) continue
          if (R < headerRowCount) wsDetail[cellRef].s = sHeader
          else wsDetail[cellRef].s = (typeof wsDetail[cellRef].v === 'number') ? sNum : sText
        }
      }
    }

    const addDetailSheet = (sheetName, dataObj, defaultHeaders) => {
      let sheetData = []
      if (dataObj && dataObj.headers && dataObj.headers.length > 0) {
        sheetData = [...dataObj.headers]
        if (dataObj.rows && dataObj.rows.length > 0) sheetData = sheetData.concat(dataObj.rows)
      } else {
        sheetData = [defaultHeaders]
      }
      
      const wsDetail = XLSX.utils.aoa_to_sheet(sheetData)
      const colWidths = []
      sheetData.forEach(row => {
        if (!row) return
        row.forEach((cell, i) => {
          const val = String(cell || '')
          const len = val.replace(/[^\x00-\xff]/g, 'xx').length 
          colWidths[i] = Math.max(colWidths[i] || 10, len + 2)
        })
      })
      wsDetail['!cols'] = colWidths.map(w => ({ wch: Math.min(w, 50) })) 
      const headerCount = (dataObj && dataObj.headers) ? dataObj.headers.length : 1
      applyStyleToDetail(wsDetail, headerCount)
      XLSX.utils.book_append_sheet(wb, wsDetail, sheetName)
    }

    const HEADERS = {
      unloading: ['项目', '细项', '状态', '单号', '日期', '厂商编码', '厂商名称', '店编码', '店别', '商品编码', '商品名称', '规格', '单位', '件数', '数量'],
      operation: ['序号', '单号', '领用类型', '行号', '单头备注', '领用日期', '商品代码', '商品名称', '包装规格', '单位', '货位', '容器', '件数', '数量', '生产日期', '批次', '厂商编码', '厂商名称', '仓位', '货主', '领用对象', '领用人', '温层', '状态'],
      storage: ['序号', '日期', '仓位', '货位', '货位用途', '温层', '容器条码', '商品代码', '商品名称', '包装规格', '库存状态', '单位', '库存件数', '库存数量', '生产日期', '批号', '到效期', '批次', '入库时间', '来源单号', '厂商编码', '厂商名称', '所属对象', '所属货主'],
      transit: ['序号', '收货单号', '订单号', '订单来源单号', '订单类型', '整单加工', '订单备注', '收货单状态', '收货人', '仓位', '商品代码', '商品名称', '包装规格', '结算单位', '单位', '收货件数', '收货数量', '金额', '容器', '收货时间', '生产日期', '到效期', '保质期(实时)', '上传时间', '厂商编码', '厂商名称', '卸货方式', '课别', '温层', '总重(kg)'],
      dsp: ['序号', '收货单号', '订单号', '订单来源单号', '店号', '区域', '订单备注', '收货单状态', '收货人', '仓位', '商品代码', '商品名称', '包装规格', '结算单位', '单位', '收货件数', '收货数量', '金额', '容器', '收货时间', '生产日期', '到效期', '保质期(实时)', '上传时间', '厂商编码', '厂商名称', '卸货方式', '课别', '温层', '总重(kg)'],
      gift: ['类别', '到货时间', '门店号', '要货方', '厂商编码', '厂商名称', '件数', '备注'],
      return: ['录单时间', '退货单时间', 'NT订单号', '货号', '商品', '规格', '店号', '店名', '厂商编码', '厂商名称', '退货数量（个）', '退货数量（个）2', '差异数量', '件数', '存储板数', '天数', '收费天数>7天', '收费板数', '通知厂商取退货时间', '提货日期', '存储库位', '备注']
    }

    const dData = bill.details_data || {}
    addDetailSheet('装卸', dData.unloading, HEADERS.unloading)
    addDetailSheet('操作费', dData.operation, HEADERS.operation)
    addDetailSheet('储存清单', dData.storage, HEADERS.storage)
    addDetailSheet('西安干线', dData.transit, HEADERS.transit)
    addDetailSheet('DSP', dData.dsp, HEADERS.dsp)
    addDetailSheet('赠品&专柜', dData.gift, HEADERS.gift)
    addDetailSheet('退货', dData.return, HEADERS.return)

    XLSX.writeFile(wb, `${bill.vendor_code}_${bill.vendor_name}_${bill.bill_month}_对账单.xlsx`)
  }

  document.getElementById('bill-month').onchange = (e) => loadBillingList(e.target.value)
}

// ================= 3. 质检报告管理 =================
async function renderQCAdmin(v) {
  const { data: vendors } = await ctx.supabase.from('vendor_profile').select('vendor_code, vendor_name')
  const vMap = {}
  ;(vendors || []).forEach(x => { vMap[x.vendor_code] = x.vendor_name })

  let currentPage = 0
  const pageSize = 20
  let keyword = ''
  let dateFilter = ''

  v.innerHTML = `
    <div class="card" style="box-shadow:none; padding:16px; margin:0;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
        <h2 style="margin:0; font-size:16px;">质检报告列表</h2>
        <div style="display:flex; gap:8px; align-items:center;">
          <input id="qc-date" type="date" title="按上传日期查询" style="width:150px; margin:0;" value="${dateFilter}" />
          <input id="qc-search" placeholder="搜索厂编/厂商名/文件名" style="width:240px; margin:0;" value="${keyword}" />
          <button class="secondary" id="btn-qc-search">查询</button>
          <button class="secondary" id="btn-qc-export" style="background:#f6ffed; border-color:#b7eb8f; color:#389e0d;">导出 Excel</button>
        </div>
      </div>

      <div class="scroll" style="max-height: calc(100vh - 240px);">
        <table>
          <tr>
            <th>上传时间</th><th>厂编</th><th>厂商名称</th><th>文件名</th>
            <th>大小</th><th>操作</th>
          </tr>
          <tbody id="qc-body"></tbody>
        </table>
      </div>
      <div id="qc-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;"></div>
    </div>`

  const loadData = async (page = 0) => {
    currentPage = page
    const tbody = document.getElementById('qc-body')
    if (!tbody) return
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:#999;">加载中...</td></tr>'

    let matchedCodes = []
    if (keyword) {
      const kw = keyword.toLowerCase()
      const matchVps = (vendors || []).filter(v => 
        (v.vendor_code || '').toLowerCase().includes(kw) || 
        (v.vendor_name || '').toLowerCase().includes(kw)
      )
      matchedCodes = matchVps.map(v => v.vendor_code)
    }

    let q = ctx.supabase.from('qc_report').select('*', { count: 'exact' })
    
    if (keyword) {
      if (matchedCodes.length > 0) {
        q = q.or(`report_name.ilike.%${keyword}%,vendor_code.in.(${matchedCodes.join(',')})`)
      } else {
        q = q.ilike('report_name', `%${keyword}%`)
      }
    }

    if (dateFilter) {
      q = q.gte('created_at', dateFilter + 'T00:00:00+08:00')
           .lte('created_at', dateFilter + 'T23:59:59.999+08:00')
    }

    const from = currentPage * pageSize
    const to = from + pageSize - 1
    q = q.order('created_at', { ascending: false }).range(from, to)

    const { data, error, count } = await q

    if (error) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#cf1322;">加载失败：${error.message}</td></tr>`
      return
    }

    tbody.innerHTML = (data || []).map(r => {
      const sizeMB = ((r.file_size || 0) / 1024 / 1024).toFixed(2)
      const timeStr = new Date(new Date(r.created_at).getTime() + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19)
      return `<tr>
        <td>${timeStr}</td>
        <td>${r.vendor_code}</td>
        <td>${vMap[r.vendor_code] || '-'}</td>
        <td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${r.report_name}">
          <a href="${r.file_url}" target="_blank" style="color:#1677ff; text-decoration:none;">${r.report_name}</a>
        </td>
        <td>${sizeMB} MB</td>
        <td>
          <button class="small secondary" data-download="${r.file_url}" data-name="${r.report_name}">下载</button>
          ${isSuper() ? `<button class="small danger" data-del-id="${r.id}" data-path="${r.file_path}" style="margin-left:8px;">删除</button>` : ''}
        </td>
      </tr>`
    }).join('') || '<tr><td colspan="6" style="text-align:center;color:#999;">无匹配数据</td></tr>'

    const totalPages = Math.ceil((count || 0) / pageSize)
    const pageEl = document.getElementById('qc-pagination')
    if (pageEl) {
      pageEl.innerHTML = `
        <span style="font-size:13px;color:#666;">共 ${count || 0} 条记录，第 ${totalPages === 0 ? 0 : currentPage + 1} / ${totalPages} 页</span>
        <button class="secondary small" id="btn-qc-prev" ${currentPage === 0 ? 'disabled' : ''} style="${currentPage === 0 ? 'opacity:0.5;' : ''}">上一页</button>
        <button class="secondary small" id="btn-qc-next" ${currentPage >= totalPages - 1 ? 'disabled' : ''} style="${currentPage >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>
      `
      document.getElementById('btn-qc-prev').onclick = () => { if (currentPage > 0) loadData(currentPage - 1) }
      document.getElementById('btn-qc-next').onclick = () => { if (currentPage < totalPages - 1) loadData(currentPage + 1) }
    }

    bindActions()
  }

  const bindActions = () => {
    v.querySelectorAll('[data-download]').forEach(btn => {
      btn.onclick = () => {
        const url = btn.dataset.download
        const name = btn.dataset.name
        const a = document.createElement('a')
        a.href = url
        a.download = name
        a.target = '_blank'
        a.click()
      }
    })

    v.querySelectorAll('[data-del-id]').forEach(btn => {
      btn.onclick = async () => {
        if (!isSuper()) return alert('只有超级管理员可以删除')
        const id = Number(btn.dataset.delId)
        const path = btn.dataset.path
        if (!confirm(`确定要删除这份质检报告吗？\n\n物理文件也会从 R2 存储中彻底删除！`)) return

        btn.disabled = true
        btn.innerText = '删除中...'

        try {
          const { data: { session } } = await ctx.supabase.auth.getSession()
          const res = await safeFetch(`/functions/v1/delete-qc`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ filePath: path })
          })

          if (!res.ok) throw new Error('R2 文件删除失败')

          const { error } = await ctx.supabase.from('qc_report').delete().eq('id', id)
          if (error) throw new Error('数据库删除失败: ' + error.message)

          await logOp('delete_qc', '删除质检报告 ' + path)
          alert('删除成功')
          loadData(currentPage)
        } catch (err) {
          alert('删除失败：' + err.message)
          btn.disabled = false
          btn.innerText = '删除'
        }
      }
    })
  }

  document.getElementById('btn-qc-search').onclick = () => {
    keyword = document.getElementById('qc-search').value.trim()
    dateFilter = document.getElementById('qc-date').value || ''
    loadData(0)
  }
  document.getElementById('qc-date').onchange = () => {
    keyword = document.getElementById('qc-search').value.trim()
    dateFilter = document.getElementById('qc-date').value || ''
    loadData(0)
  }
  document.getElementById('qc-search').onkeydown = (e) => {
    if (e.key === 'Enter') document.getElementById('btn-qc-search').click()
  }

  document.getElementById('btn-qc-export').onclick = async () => {
    try {
      let allReports = []
      let page = 0
      let hasMore = true
      
      while(hasMore) {
        let q = ctx.supabase.from('qc_report').select('*')
          .order('created_at', { ascending: false })
          .range(page * 1000, (page + 1) * 1000 - 1)
        
        if (keyword) {
          let matchedCodes = []
          const kw = keyword.toLowerCase()
          const matchVps = (vendors || []).filter(v => 
            (v.vendor_code || '').toLowerCase().includes(kw) || 
            (v.vendor_name || '').toLowerCase().includes(kw)
          )
          matchedCodes = matchVps.map(v => v.vendor_code)

          if (matchedCodes.length > 0) {
            q = q.or(`report_name.ilike.%${keyword}%,vendor_code.in.(${matchedCodes.join(',')})`)
          } else {
            q = q.ilike('report_name', `%${keyword}%`)
          }
        }

        if (dateFilter) {
          q = q.gte('created_at', dateFilter + 'T00:00:00+08:00')
               .lte('created_at', dateFilter + 'T23:59:59.999+08:00')
        }

        const { data, error } = await q
        if (error) throw error

        if (data && data.length > 0) {
          allReports = allReports.concat(data)
          page++
          if (data.length < 1000) hasMore = false
        } else {
          hasMore = false
        }
      }

      const listToExport = allReports.map(r => ({
        '上传时间': new Date(new Date(r.created_at).getTime() + 8 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19),
        '厂编': r.vendor_code,
        '厂商名称': vMap[r.vendor_code] || '',
        '文件名': r.report_name,
        '文件大小(MB)': ((r.file_size || 0) / 1024 / 1024).toFixed(2),
        '下载链接': r.file_url
      }))

      if (!listToExport.length) return alert('无数据可导出')

      const ws = XLSX.utils.json_to_sheet(listToExport)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '质检报告汇总')
      XLSX.writeFile(wb, `质检报告汇总_${new Date().getTime()}.xlsx`)
      logOp('export_qc', '导出质检报告数据')
    } catch(e) {
      alert('导出失败：' + e.message)
    }
  }

  loadData(0)
}

// ================= 4. 厂商管理 =================
async function renderVendors(v) {
  const { data: whsRaw } = await ctx.supabase.from('warehouse').select('*').eq('status', 1)
  const whs = accessibleWhs(whsRaw)
  const { data: vpsRaw } = await ctx.supabase.from('vendor_profile')
    .select('*')
    .eq('account_type', 'vendor')
    .order('created_at', { ascending: false })

  const { data: adminList } = await ctx.supabase.from('admin_users').select('id')
  const adminIdSet = new Set((adminList||[]).map(a => a.id))
  const vps = (vpsRaw||[]).filter(p =>
    !adminIdSet.has(p.id) && !(p.vendor_code || '').startsWith('ADMIN_')
  )

  const { data: vws } = await ctx.supabase.from('vendor_warehouse').select('*')
  const vwMap = {}
  ;(vws||[]).forEach(x => { (vwMap[x.vendor_id] ||= []).push({ code: x.warehouse_code, features: x.features || [] }) })

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>创建厂商</h2>
      <div class="row">
        <input id="v-code" placeholder="厂编 *" />
        <input id="v-name" placeholder="厂商名称 *" />
        <input id="v-contact" placeholder="联系人 *" />
        <input id="v-phone" placeholder="手机号 *" />
        <input id="v-pwd" placeholder="初始密码 *" />
      </div>
      <div class="row">
        <select id="v-wh" multiple style="height:80px;${singleWhStyle(whs)}">
          ${(whs||[]).map(w=>`<option value="${w.warehouse_code}" ${whs.length === 1 ? 'selected' : ''}>${w.warehouse_name}</option>`).join('')}
        </select>
      </div>
      <button id="btn-create-vendor">创建厂商</button>
      <div id="vendor-msg"></div>
    </div>
    <div class="card" style="box-shadow:none;padding:0 0 16px;border:2px dashed #91caff;">
      <h2>批量导入厂商</h2>
      <div class="row">
        <div style="flex:2;">
          <label>选择 Excel 文件（列：厂编 / 厂商名称 / 联系人 / 联系电话）</label>
          <input id="batch-file" type="file" accept=".xlsx,.xls" />
        </div>
      </div>
      <div class="row" style="margin-top:8px;align-items:flex-start;">
        <div style="flex:1;">
          <label>授权仓库（可多选）*</label>
          <select id="batch-wh" multiple style="height:88px;width:100%;">
            ${(whs||[]).map(w=>`<option value="${w.warehouse_code}" ${(whs||[]).length===1?'selected':''}>${w.warehouse_name || w.warehouse_code}</option>`).join('')}
          </select>
        </div>
        <div style="flex:1;">
          <label>开放功能</label>
          <div style="display:flex;flex-wrap:wrap;gap:8px;font-size:13px;color:#555;padding-top:6px;">
            ${[['fill','入库/出库填报'],['walkin','越库排队'],['checkin','到仓信息'],['bills','我的单据'],['products','商品资料'],['qc','质检报告'],['billing','我的对账']].map(([k,label]) => `
              <label style="display:flex;align-items:center;gap:4px;">
                <input type="checkbox" class="batch-feat" value="${k}" checked /> ${label}
              </label>`).join('')}
          </div>
        </div>
      </div>
      <p style="font-size:12px;color:#666;margin:8px 0;">
        统一初始密码：<strong>888888</strong>；授权仓库和功能按上面选择批量写入，导入后仍可单独调整。
      </p>
      <button id="btn-batch-import">开始批量导入</button>
      <div id="batch-msg"></div>
      <div id="batch-preview" style="margin-top:12px;"></div>
    </div>
    <div class="card" style="box-shadow:none;padding:0;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
        <h2 style="margin:0;">厂商列表（<span id="v-total-count">${vps.length}</span>）</h2>
        <div style="display:flex; align-items:center; gap:8px; width:300px;">
          <input id="v-search" placeholder="输入厂编/名称/联系人/手机/仓库搜索" style="margin:0;" />
          <button class="secondary small" id="btn-v-clear" style="display:none; padding:8px;">清空</button>
        </div>
      </div>
      <div class="scroll">
        <table>
          <tr><th>厂编</th><th>名称</th><th>联系人</th><th>手机</th><th>授权仓库</th><th>状态</th><th>操作</th></tr>
          <tbody id="v-table-body"></tbody>
        </table>
      </div>
      <div id="v-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;"></div>
    </div>
    <div id="vendor-edit-panel"></div>`

  let currentPage = 0
  const pageSize = 20
  let keyword = ''

  const renderVendorTable = () => {
    const kw = keyword.toLowerCase().trim()
    const filtered = vps.filter(p => {
      const whsStr = (vwMap[p.id] || []).map(x => x.code).join(', ').toLowerCase()
      const matchCode = (p.vendor_code || '').toLowerCase().includes(kw)
      const matchName = (p.vendor_name || '').toLowerCase().includes(kw)
      const matchContact = (p.contact_name || '').toLowerCase().includes(kw)
      const matchPhone = (p.contact_phone || '').includes(kw)
      const matchWh = whsStr.includes(kw)
      return matchCode || matchName || matchContact || matchPhone || matchWh
    })

    const totalEl = document.getElementById('v-total-count')
    if (totalEl) totalEl.innerText = kw ? `${filtered.length}/${vps.length}` : vps.length

    const totalPages = Math.ceil(filtered.length / pageSize)
    const paginated = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

    const tbody = document.getElementById('v-table-body')
    if (!tbody) return
    
    tbody.innerHTML = paginated.map(p => `<tr>
      <td>${p.vendor_code||''}</td>
      <td>${p.vendor_name||''}</td>
      <td>${p.contact_name||''}</td>
      <td>${p.contact_phone||''}</td>
      <td>${(vwMap[p.id]||[]).map(x => x.code).join(', ')||'-'}</td>
      <td>${p.status===1?'<span class="stat ok">启用</span>':'<span class="stat no">禁用</span>'}</td>
      <td>
        <button class="small secondary" data-act="edit" data-id="${p.id}">修改</button>
        <button class="small secondary" data-act="toggle" data-id="${p.id}" data-enable="${p.status===1?'0':'1'}">${p.status===1?'禁用':'启用'}</button>
        <button class="small secondary" data-act="grant" data-id="${p.id}" data-code="${p.vendor_code}">授权仓库与功能</button>
        <button class="small secondary" data-act="reset" data-id="${p.id}" data-code="${p.vendor_code}">重置密码</button>
        ${isSuper() ? `<button class="small danger" data-act="del" data-id="${p.id}" data-code="${p.vendor_code}">删除</button>` : ''}
      </td>
    </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;color:#999;">暂无匹配数据</td></tr>'

    const pageEl = document.getElementById('v-pagination')
    if (pageEl) {
      pageEl.innerHTML = `
        <span style="font-size:13px;color:#666;">共 ${filtered.length} 条记录，第 ${totalPages === 0 ? 0 : currentPage + 1} / ${totalPages} 页</span>
        <button class="secondary small" id="btn-v-prev" ${currentPage === 0 ? 'disabled' : ''} style="${currentPage === 0 ? 'opacity:0.5;' : ''}">上一页</button>
        <button class="secondary small" id="btn-v-next" ${currentPage >= totalPages - 1 ? 'disabled' : ''} style="${currentPage >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>
      `
      document.getElementById('btn-v-prev').onclick = () => { if (currentPage > 0) { currentPage--; renderVendorTable(); } }
      document.getElementById('btn-v-next').onclick = () => { if (currentPage < totalPages - 1) { currentPage++; renderVendorTable(); } }
    }

    bindTableActions()
  }

  const bindTableActions = () => {
    v.querySelectorAll('button[data-act]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.id
        const act = b.dataset.act

        if (act === 'edit') {
          const p = vps.find(x => x.id === id)
          if (!p) return
          const panel = document.getElementById('vendor-edit-panel')
          panel.innerHTML = `
            <div class="card" style="border:2px solid #1677ff;">
              <h2>修改厂商 · ${p.vendor_code}</h2>
              <div id="ve-msg"></div>
              <div class="row">
                <div><label>厂商名称 *</label><input id="ve-name" value="${p.vendor_name||''}" /></div>
                <div><label>联系人 *</label><input id="ve-contact" value="${p.contact_name||''}" /></div>
                <div><label>手机号 *</label><input id="ve-phone" value="${p.contact_phone||''}" /></div>
              </div>
              <button id="btn-ve-save">保存</button>
              <button class="secondary" id="btn-ve-cancel">取消</button>
            </div>`
          document.getElementById('btn-ve-cancel').onclick = () => panel.innerHTML = ''
          document.getElementById('btn-ve-save').onclick = async () => {
            const msgEl = document.getElementById('ve-msg')
            const name = document.getElementById('ve-name').value.trim()
            const contact = document.getElementById('ve-contact').value.trim()
            const phone = document.getElementById('ve-phone').value.trim()
            if (!name || !contact || !phone) {
              msgEl.innerHTML = ctx.msg('厂商名称、联系人、手机号为必填', false); return
            }
            const { error } = await ctx.supabase.from('vendor_profile')
              .update({ vendor_name: name, contact_name: contact, contact_phone: phone })
              .eq('id', id)
            if (error) {
              msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false); return
            }
            await logOp('update_vendor', '厂商 ' + p.vendor_code, {
              fields: ['vendor_name','contact_name','contact_phone']
            })
            alert('已保存')
            renderTab('vendors')
          }
          return
        }

        if (act === 'toggle') {
          const enable = b.dataset.enable === '1'
          const action = enable ? '启用' : '禁用'
          const p = vps.find(x => x.id === id)
          if (!confirm(`确定${action}该厂商？`)) return
          const { data: { session } } = await ctx.supabase.auth.getSession()
          const res = await safeFetch(`/functions/v1/toggle-user-status`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ user_id: id, account_type: 'vendor', enable })
          })
          const json = await res.json()
          if (res.ok) {
            await logOp('toggle_vendor', '厂商 ' + (p?.vendor_code || id), { enable })
            alert(`已${action}`)
            renderTab('vendors')
          } else {
            alert(`${action}失败：` + ctx.translateError(json.error || '未知错误'))
          }
          return
        }

        if (act === 'grant') {
          const code = b.dataset.code
          const current = vwMap[id] || []
          const FEATURES = [
            ['fill', '入库/出库填报'],
            ['walkin', '越库排队'],
            ['checkin', '到仓信息'],
            ['bills', '我的单据'],
            ['products', '商品资料'],
            ['qc', '质检报告'],
            ['billing', '我的对账']
          ]
          const modal = document.createElement('div')
          modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
          const rows = (whs || []).map(w => {
            const ex = current.find(x => x.code === w.warehouse_code)
            const checked = !!ex
            const feats = (ex && ex.features && ex.features.length)
              ? ex.features
              : (w.default_features && w.default_features.length ? w.default_features : ['checkin'])
            return `<div style="border:1px solid #eee;border-radius:8px;padding:10px;margin-bottom:8px;">
              <label style="display:flex;align-items:center;gap:6px;font-weight:600;">
                <input type="checkbox" class="gv-wh" value="${w.warehouse_code}" ${checked ? 'checked' : ''} />
                ${w.warehouse_name || w.warehouse_code}
              </label>
              <div class="gv-feats" data-wh="${w.warehouse_code}" style="display:flex;flex-wrap:wrap;gap:10px;margin-top:8px;padding-left:22px;${checked ? '' : 'opacity:.4;pointer-events:none;'}">
                ${FEATURES.map(([k, label]) => `<label style="font-size:13px;color:#555;display:flex;align-items:center;gap:4px;">
                  <input type="checkbox" class="gv-feat" data-wh="${w.warehouse_code}" value="${k}" ${feats.includes(k) ? 'checked' : ''} /> ${label}
                </label>`).join('')}
              </div>
            </div>`
          }).join('')
          modal.innerHTML = `
            <div style="background:#fff;border-radius:12px;padding:22px;width:640px;max-width:100%;max-height:90vh;display:flex;flex-direction:column;">
              <h3 style="margin-bottom:6px;">授权仓库与功能 · ${code}</h3>
              <p style="font-size:13px;color:#666;margin-bottom:12px;">勾选仓库后再选该仓开放的功能；新授权默认只开「到仓信息」。</p>
              <div style="overflow:auto;flex:1;">${rows || '<p style="color:#999;">暂无仓库</p>'}</div>
              <div id="gv-msg" style="color:#cf1322;font-size:13px;margin-top:8px;"></div>
              <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
                <button class="secondary" id="gv-cancel">取消</button>
                <button id="gv-save">保存</button>
              </div>
            </div>`
          document.body.appendChild(modal)
          modal.querySelectorAll('.gv-wh').forEach(cb => {
            cb.onchange = () => {
              const box = modal.querySelector(`.gv-feats[data-wh="${cb.value}"]`)
              if (!box) return
              box.style.opacity = cb.checked ? '1' : '.4'
              box.style.pointerEvents = cb.checked ? 'auto' : 'none'
            }
          })
          modal.querySelector('#gv-cancel').onclick = () => modal.remove()
          modal.querySelector('#gv-save').onclick = async () => {
            const m = modal.querySelector('#gv-msg')
            const codes = []
            const features = {}
            modal.querySelectorAll('.gv-wh:checked').forEach(cb => {
              const wh = cb.value
              codes.push(wh)
              const feats = Array.from(modal.querySelectorAll(`.gv-feat[data-wh="${wh}"]:checked`)).map(x => x.value)
              features[wh] = feats.length ? feats : ['checkin']
            })
            if (!codes.length) { m.innerText = '请至少选择一个仓库'; return }
            const btn = modal.querySelector('#gv-save')
            btn.disabled = true
            btn.innerText = '保存中...'
            const { data: { session } } = await ctx.supabase.auth.getSession()
            try {
              const res = await safeFetch(`/functions/v1/grant-warehouse`, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${session.access_token}`
                },
                body: JSON.stringify({ vendor_id: id, vendor_code: code, warehouse_codes: codes, features })
              })
              if (!res.ok) {
                const j = await res.json().catch(() => ({}))
                m.innerText = '授权失败：' + (j.error || res.status)
                btn.disabled = false
                btn.innerText = '保存'
                return
              }
              await logOp('grant_vendor_warehouse', '厂商 ' + code, { warehouse_codes: codes, features })
              modal.remove()
              alert('授权成功')
              renderTab('vendors')
            } catch (e) {
              m.innerText = '授权失败：' + (e.message || e)
              btn.disabled = false
              btn.innerText = '保存'
            }
          }
          return
        }

        if (act === 'reset') {
          const p = vps.find(x => x.id === id)
          const pwd = prompt('输入新密码（至少 6 位）')
          if (!pwd || pwd.length < 6) return alert('密码太短')
          const { data: { session } } = await ctx.supabase.auth.getSession()
          const res = await safeFetch(`/functions/v1/reset-password`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ user_id: id, new_password: pwd })
          })
          if (res.ok) {
            await logOp('reset_vendor_pwd', '厂商 ' + (p?.vendor_code || id))
            alert('重置成功')
          } else {
            alert('重置失败，请重试')
          }
          return
        }

        if (act === 'del') {
          const code = b.dataset.code
          if (!confirm(`确定删除厂商「${code}」？\n\n会同时删除：\n- Auth 用户\n- 厂商档案\n- 仓库授权\n\n此操作不可撤销！`)) return

          const { data: { session } } = await ctx.supabase.auth.getSession()
          const res = await safeFetch(`/functions/v1/delete-vendor`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ vendor_id: id })
          })
          const json = await res.json()
          if (res.ok) {
            await logOp('delete_vendor', '厂商 ' + code)
            alert('已删除')
            renderTab('vendors')
          } else {
            alert('删除失败：' + ctx.translateError(json.error || '未知错误'))
          }
          return
        }
      }
    })
  }

  const searchInput = document.getElementById('v-search')
  const clearBtn = document.getElementById('btn-v-clear')
  if (searchInput && clearBtn) {
    searchInput.oninput = (e) => {
      const val = e.target.value
      clearBtn.style.display = val ? 'block' : 'none'
      keyword = val
      currentPage = 0
      renderVendorTable()
    }
    clearBtn.onclick = () => {
      searchInput.value = ''
      clearBtn.style.display = 'none'
      keyword = ''
      currentPage = 0
      renderVendorTable()
    }
  }
  renderVendorTable()

  document.getElementById('btn-create-vendor').onclick = async () => {
    const whSel = document.getElementById('v-wh')
    const whsSel = Array.from(whSel.selectedOptions).map(o => o.value)
    if (!whsSel.length) return document.getElementById('vendor-msg').innerHTML = ctx.msg('请选择授权仓库', false)
    const code = document.getElementById('v-code').value.trim()
    const name = document.getElementById('v-name').value.trim()
    const contact = document.getElementById('v-contact').value.trim()
    const phone = document.getElementById('v-phone').value.trim()
    const pwd = document.getElementById('v-pwd').value
    if (!code || !name || !contact || !phone || !pwd) {
      return document.getElementById('vendor-msg').innerHTML = ctx.msg('厂编、名称、联系人、手机号、密码为必填', false)
    }
    const { data: { session } } = await ctx.supabase.auth.getSession()
    const res = await safeFetch(`/functions/v1/create-vendor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        vendor_code: code, vendor_name: name,
        contact_name: contact, contact_phone: phone,
        password: pwd, warehouse_codes: whsSel
      })
    })
    const json = await res.json()
    if (res.ok) {
      document.getElementById('vendor-msg').innerHTML = ctx.msg(`创建成功，登录邮箱：${json.email}`, true)
      await logOp('create_vendor', '厂商 ' + code, { vendor_name: name, contact_name: contact })
      renderTab('vendors')
    } else {
      document.getElementById('vendor-msg').innerHTML = ctx.msg(ctx.translateError(json.error), false)
    }
  }

  const whDefaults = new Map((whs || []).map(w => [w.warehouse_code, w.default_features || ['checkin']]))
  const applyBatchDefaults = () => {
    const sel = document.getElementById('batch-wh')
    const codes = Array.from(sel?.selectedOptions || []).map(o => o.value)
    if (codes.length !== 1) return
    const defs = whDefaults.get(codes[0]) || ['checkin']
    document.querySelectorAll('.batch-feat').forEach(cb => {
      cb.checked = defs.includes(cb.value)
    })
  }
  const batchWhEl = document.getElementById('batch-wh')
  if (batchWhEl) {
    batchWhEl.onchange = applyBatchDefaults
    if (Array.from(batchWhEl.selectedOptions).length === 1) applyBatchDefaults()
  }

  const btnBatchImport = document.getElementById('btn-batch-import')
  if (btnBatchImport) btnBatchImport.onclick = async () => {
    const file = document.getElementById('batch-file').files[0]
    const msgEl = document.getElementById('batch-msg')
    const previewEl = document.getElementById('batch-preview')

    if (!file) {
      msgEl.innerHTML = ctx.msg('请选择 Excel 文件', false)
      return
    }

    msgEl.innerHTML = ctx.msg('解析文件中...', true)

    try {
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf)
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { defval: '' })

      const list = rows.map(r => ({
        vendor_code: String(r['厂编'] || r['vendor_code'] || '').trim(),
        vendor_name: String(r['厂商名称'] || r['vendor_name'] || '').trim(),
        contact_name: String(r['联系人'] || r['contact_name'] || '').trim(),
        contact_phone: String(r['联系电话'] || r['手机号'] || r['contact_phone'] || '').trim()
      })).filter(x => x.vendor_code && x.vendor_name)

      if (!list.length) {
        msgEl.innerHTML = ctx.msg('未解析到有效数据（需含「厂编」和「厂商名称」列）', false)
        return
      }

      previewEl.innerHTML = `
        <p style="color:#333;margin-bottom:8px;">
          共解析 <strong>${list.length}</strong> 条，预览前 5 条：
        </p>
        <div class="scroll" style="max-height:200px;">
          <table>
            <tr><th>厂编</th><th>厂商名称</th><th>联系人</th><th>联系电话</th></tr>
            ${list.slice(0, 5).map(x => `<tr>
              <td>${x.vendor_code}</td>
              <td>${x.vendor_name}</td>
              <td>${x.contact_name}</td>
              <td>${x.contact_phone}</td>
            </tr>`).join('')}
          </table>
        </div>
        <p style="color:#d46b08;margin-top:12px;">
          确认无误后，点击下方按钮开始导入。
        </p>
        <button id="btn-batch-confirm">确认导入 ${list.length} 个厂商</button>
      `

      document.getElementById('btn-batch-confirm').onclick = async () => {
        const whSel = document.getElementById('batch-wh')
        const warehouseCodes = Array.from(whSel?.selectedOptions || []).map(o => o.value)
        const featureCodes = Array.from(document.querySelectorAll('.batch-feat:checked')).map(x => x.value)
        const featureLabels = {
          fill: '入库/出库填报', walkin: '越库排队', checkin: '到仓信息',
          bills: '我的单据', products: '商品资料', qc: '质检报告', billing: '我的对账'
        }

        if (!warehouseCodes.length) {
          msgEl.innerHTML = ctx.msg('请选择授权仓库', false)
          return
        }
        if (!featureCodes.length) {
          msgEl.innerHTML = ctx.msg('请至少选择一个功能', false)
          return
        }

        if (!confirm(`确定导入 ${list.length} 个厂商？\n\n统一密码：888888\n授权仓库：${warehouseCodes.map(c => (whs || []).find(w => w.warehouse_code === c)?.warehouse_name || c).join('、')}\n功能：${featureCodes.map(k => featureLabels[k] || k).join('、')}`)) return

        msgEl.innerHTML = ctx.msg(`导入中（0 / ${list.length}）...`, true)
        previewEl.innerHTML = ''

        const success = []
        const failed = []
        const { data: { session } } = await ctx.supabase.auth.getSession()

        for (let i = 0; i < list.length; i++) {
          const item = list[i]
          msgEl.innerHTML = ctx.msg(`导入中（${i+1} / ${list.length}）：${item.vendor_code} ${item.vendor_name}...`, true)
          try {
            const res = await safeFetch(`/functions/v1/create-vendor`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
              },
              body: JSON.stringify({
                vendor_code: item.vendor_code,
                vendor_name: item.vendor_name,
                contact_name: item.contact_name,
                contact_phone: item.contact_phone,
                password: '888888',
                warehouse_codes: warehouseCodes,
                features: featureCodes
              })
            })
            const json = await res.json()
            if (res.ok && json.ok) success.push(item)
            else failed.push({ ...item, error: json.error || '未知错误' })
          } catch (e) {
            failed.push({ ...item, error: String(e) })
          }
        }

        await logOp('batch_import_vendor', '批量导入厂商', {
          total: list.length,
          success: success.length,
          failed: failed.length,
          warehouse_codes: warehouseCodes,
          features: featureCodes,
          success_list: success.map(x => x.vendor_code),
          failed_list: failed.map(x => ({ vendor_code: x.vendor_code, error: x.error }))
        })

        let html = `
          <div class="msg ${failed.length === 0 ? 'ok' : 'err'}" style="margin-top:12px;">
            <strong>导入完成</strong><br>
            成功：${success.length} 个<br>
            失败：${failed.length} 个
          </div>
        `
        if (failed.length > 0) {
          html += `
            <details style="margin-top:8px;">
              <summary style="cursor:pointer;color:#cf1322;">查看失败详情</summary>
              <div class="scroll" style="max-height:300px;margin-top:8px;">
                <table>
                  <tr><th>厂编</th><th>厂商名称</th><th>失败原因</th></tr>
                  ${failed.map(f => `<tr>
                    <td>${f.vendor_code}</td>
                    <td>${f.vendor_name}</td>
                    <td style="color:#cf1322;font-size:12px;">${f.error}</td>
                  </tr>`).join('')}
                </table>
              </div>
            </details>
          `
        }
        msgEl.innerHTML = html
        if (success.length > 0) setTimeout(() => renderTab('vendors'), 2000)
      }
    } catch (e) {
      msgEl.innerHTML = ctx.msg('解析失败：' + e.message, false)
    }
  }
}

// ================= 4.5 物流商管理 =================
function buildVendorPicker(rootId, allVendors, initialSelected = []) {
  const root = document.getElementById(rootId)
  if (!root) return { getSelected: () => [] }
  let selected = [...initialSelected]

  function render() {
    const selectedSet = new Set(selected)
    root.innerHTML = `
      <div style="position:relative;">
        <input id="${rootId}-input" placeholder="输入厂编开头搜索..." autocomplete="off"
          style="margin-bottom:6px;" />
        <div id="${rootId}-suggest"
          style="position:absolute;top:100%;left:0;right:0;background:#fff;border:1px solid #eee;border-radius:4px;
                 box-shadow:0 4px 12px rgba(0,0,0,.1);z-index:100;display:none;max-height:200px;overflow:auto;"></div>
      </div>
      <div id="${rootId}-tags" style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
        ${selected.map(code => {
          const vd = allVendors.find(x => x.vendor_code === code)
          const name = vd?.vendor_name || ''
          return `<span style="display:inline-flex;align-items:center;gap:6px;background:#e6f4ff;color:#1677ff;
                                border:1px solid #91caff;border-radius:14px;padding:4px 12px;font-size:12px;">
            ${code}${name?' · '+name:''}
            <span data-rm="${code}" style="cursor:pointer;font-weight:bold;color:#1677ff;
                  padding:2px 8px;font-size:14px;line-height:1;user-select:none;border-radius:8px;
                  background:#fff;border:1px solid #91caff;"
                  onmouseover="this.style.background='#1677ff';this.style.color='#fff';"
                  onmouseout="this.style.background='#fff';this.style.color='#1677ff';">×</span>
          </span>`
        }).join('')}
      </div>`

    const input = document.getElementById(`${rootId}-input`)
    const suggest = document.getElementById(`${rootId}-suggest`)
    if (!input || !suggest) return

    function doSearch() {
      const kw = input.value.trim()
      if (!kw) { suggest.style.display = 'none'; return }
      const matches = allVendors
        .filter(v => !selectedSet.has(v.vendor_code) && v.vendor_code.startsWith(kw))
        .slice(0, 3)
      if (!matches.length) { suggest.style.display = 'none'; return }
      suggest.innerHTML = matches.map(v =>
        `<div data-pick="${v.vendor_code}"
              style="padding:8px 10px;cursor:pointer;font-size:13px;border-bottom:1px solid #f5f5f5;user-select:none;"
              onmouseover="this.style.background='#f5f5f5'"
              onmouseout="this.style.background='#fff'">
          ${v.vendor_code} - ${v.vendor_name||''}
        </div>`
      ).join('')
      suggest.style.display = 'block'

      suggest.querySelectorAll('[data-pick]').forEach(el => {
        el.onmousedown = (e) => {
          e.preventDefault()
          e.stopPropagation()
          const code = el.dataset.pick
          if (!selected.includes(code)) selected.push(code)
          input.value = ''
          render()
          document.getElementById(`${rootId}-input`)?.focus()
        }
      })
    }

    input.oninput = doSearch
    input.onfocus = doSearch
    input.onblur = () => {
      setTimeout(() => { suggest.style.display = 'none' }, 300)
    }

    root.querySelectorAll('[data-rm]').forEach(el => {
      el.onmousedown = (e) => {
        e.preventDefault()
        e.stopPropagation()
        const code = el.dataset.rm
        selected = selected.filter(c => c !== code)
        render()
      }
    })
  }

  render()
  return {
    getSelected: () => selected
  }
}

async function renderLogistics(v) {
  const { data: vps } = await ctx.supabase.from('vendor_profile')
    .select('*')
    .eq('account_type', 'logistics')
    .order('created_at', { ascending: false })

  const { data: lvs } = await ctx.supabase.from('logistics_vendor').select('*')
  const lvMap = {}
  ;(lvs||[]).forEach(x => { (lvMap[x.logistics_id] ||= []).push(x.vendor_code) })

  const { data: allVendors } = await ctx.supabase.from('vendor_profile')
    .select('vendor_code, vendor_name')
    .eq('account_type', 'vendor')
    .order('vendor_code')

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>创建物流商</h2>
      <div class="row">
        <input id="lg-code" placeholder="物流商编号 (必须 999 开头) *" />
        <input id="lg-name" placeholder="物流商名称 *" />
        <input id="lg-pwd" placeholder="初始密码 *" />
      </div>
      <div class="row">
        <div style="flex:1;">
          <label>负责厂商 *（输入厂编开头搜索，最多 3 条建议）</label>
          <div id="lg-picker"></div>
        </div>
      </div>
      <button id="btn-create-logistics" style="margin-top:8px;">创建物流商</button>
      <div id="lg-msg"></div>
    </div>
    <div class="card" style="box-shadow:none;padding:0;">
      <h2>物流商列表（${(vps||[]).length}）</h2>
      <div class="scroll">
        <table>
          <tr><th>编号</th><th>名称</th><th>负责厂商</th><th>状态</th><th>操作</th></tr>
          <tbody>${(vps||[]).map(p => `<tr>
            <td>${p.vendor_code||''}</td>
            <td>${p.vendor_name||''}</td>
            <td style="font-size:12px;color:#666;">${(lvMap[p.id]||[]).join(', ')||'-'}</td>
            <td>${p.status===1?'<span class="stat ok">启用</span>':'<span class="stat no">禁用</span>'}</td>
            <td>
              <button class="small secondary" data-act="manage-vendors" data-id="${p.id}" data-code="${p.vendor_code}">管理厂商</button>
              <button class="small secondary" data-act="reset" data-id="${p.id}" data-code="${p.vendor_code}">重置密码</button>
              ${isSuper() ? `<button class="small danger" data-act="del" data-id="${p.id}" data-code="${p.vendor_code}">删除</button>` : ''}
            </td>
          </tr>`).join('') || '<tr><td colspan="5">无数据</td></tr>'}</tbody>
        </table>
      </div>
    </div>
    <div id="modal-root"></div>`

  const lgPicker = buildVendorPicker('lg-picker', allVendors || [], [])

  document.getElementById('btn-create-logistics').onclick = async () => {
    const msgEl = document.getElementById('lg-msg')
    const code = document.getElementById('lg-code').value.trim()
    const name = document.getElementById('lg-name').value.trim()
    const pwd = document.getElementById('lg-pwd').value
    const codes = lgPicker.getSelected()

    if (!code) { msgEl.innerHTML = ctx.msg('请填写物流商编号', false); return }
    if (!/^999\d+$/.test(code)) {
      msgEl.innerHTML = ctx.msg('物流商编号必须是以 999 开头的纯数字（如 999001）', false);
      return
    }
    if (!name) { msgEl.innerHTML = ctx.msg('请填写物流商名称', false); return }
    if (!pwd || pwd.length < 6) { msgEl.innerHTML = ctx.msg('密码至少 6 位', false); return }
    if (!codes.length) { msgEl.innerHTML = ctx.msg('请至少选择一个负责厂商', false); return }

    msgEl.innerHTML = ctx.msg('创建中...', true)

    const { data: { session } } = await ctx.supabase.auth.getSession()
    const res = await safeFetch(`/functions/v1/create-logistics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        logistics_code: code,
        logistics_name: name,
        password: pwd,
        vendor_codes: codes
      })
    })
    const json = await res.json()
    if (res.ok) {
      msgEl.innerHTML = ctx.msg(`创建成功，登录邮箱：${json.email}`, true)
      await logOp('create_logistics', '物流商 ' + code, { vendor_codes: codes })
      renderTab('logistics')
    } else {
      msgEl.innerHTML = ctx.msg(ctx.translateError(json.error || '创建失败'), false)
    }
  }

  v.querySelectorAll('button[data-act]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.id
      const act = b.dataset.act
      const code = b.dataset.code

      if (act === 'manage-vendors') {
        const modal = document.getElementById('modal-root')
        modal.innerHTML = `
          <div style="position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;">
            <div style="background:#fff;border-radius:8px;padding:24px;max-width:560px;width:90%;max-height:80vh;display:flex;flex-direction:column;">
              <h2 style="margin-bottom:16px;">管理负责厂商 · ${code}</h2>
              <div style="flex:1;overflow:auto;margin-bottom:16px;">
                <label style="font-size:12px;color:#666;">输入厂编开头搜索，最多 3 条建议</label>
                <div id="mv-picker"></div>
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;">
                <button class="secondary" id="btn-modal-cancel">取消</button>
                <button id="btn-modal-save">保存</button>
              </div>
            </div>
          </div>`

        const mvPicker = buildVendorPicker('mv-picker', allVendors || [], lvMap[id] || [])

        document.getElementById('btn-modal-cancel').onclick = () => { modal.innerHTML = '' }

        document.getElementById('btn-modal-save').onclick = async () => {
          const finalCodes = mvPicker.getSelected()
          const { data: { session } } = await ctx.supabase.auth.getSession()
          const res = await safeFetch(`/functions/v1/grant-logistics-vendors`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ logistics_id: id, vendor_codes: finalCodes })
          })
          if (res.ok) {
            await logOp('grant_logistics_vendors', '物流商 ' + code, { vendor_codes: finalCodes })
            modal.innerHTML = ''
            renderTab('logistics')
          } else {
            const txt = await res.text()
            let m = '保存失败，请重试'
            try { m = ctx.translateError(JSON.parse(txt).error) } catch(e) {}
            alert(m)
          }
        }
        return
      }

      if (act === 'reset') {
        const pwd = prompt('输入新密码（至少 6 位）')
        if (!pwd || pwd.length < 6) return alert('密码太短')
        const { data: { session } } = await ctx.supabase.auth.getSession()
        const res = await safeFetch(`/functions/v1/reset-password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({ user_id: id, new_password: pwd })
        })
        if (res.ok) {
          await logOp('reset_logistics_pwd', '物流商 ' + code)
          alert('重置成功')
        } else {
          alert('重置失败，请重试')
        }
        return
      }

      if (act === 'del') {
        if (!confirm(`确定删除物流商「${code}」？\n\n会同时删除：\n- Auth 用户\n- 物流商档案\n- 负责厂商关联\n\n此操作不可撤销！`)) return

        const { data: { session } } = await ctx.supabase.auth.getSession()
        const res = await safeFetch(`/functions/v1/delete-logistics`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({ logistics_id: id })
        })
        const json = await res.json()
        if (res.ok) {
          await logOp('delete_logistics', '物流商 ' + code)
          alert('已删除')
          renderTab('logistics')
        } else {
          alert('删除失败：' + ctx.translateError(json.error || '未知错误'))
        }
        return
      }
    }
  })
}

// ================= 5. 管理员管理 =================
async function renderAdmins(v) {
  const { data: whs } = await ctx.supabase.from('warehouse').select('*').eq('status', 1)
  const { data: admins } = await ctx.supabase.from('admin_users').select('*').order('created_at', { ascending: false })

  const adminIds = (admins || []).map(a => a.id)
  let adminWarehouses = []
  let adminProfiles = []
  if (adminIds.length) {
    const { data: vw } = await ctx.supabase.from('vendor_warehouse')
      .select('vendor_id, vendor_code, warehouse_code, features').in('vendor_id', adminIds)
    adminWarehouses = vw || []
    const { data: vps } = await ctx.supabase.from('vendor_profile')
      .select('id, vendor_code').in('id', adminIds)
    adminProfiles = vps || []
  }
  const whName = new Map((whs || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))
  const whByAdmin = new Map()
  const codeByAdmin = new Map()
  const featByAdmin = new Map()
  adminWarehouses.forEach(r => {
    if (!whByAdmin.has(r.vendor_id)) whByAdmin.set(r.vendor_id, [])
    whByAdmin.get(r.vendor_id).push(r.warehouse_code)
    if (r.vendor_code) codeByAdmin.set(r.vendor_id, r.vendor_code)
    if (!featByAdmin.has(r.vendor_id)) featByAdmin.set(r.vendor_id, new Set())
    ;(r.features || []).forEach(f => featByAdmin.get(r.vendor_id).add(f))
  })
  adminProfiles.forEach(p => codeByAdmin.set(p.id, p.vendor_code))

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>创建管理员</h2>
      <div class="row">
        <input id="ad-login" placeholder="登录名（英文）*" />
        <input id="ad-name" placeholder="姓名 *" />
        <input id="ad-phone" placeholder="手机号" />
        <input id="ad-pwd" placeholder="初始密码 *" />
      </div>
      <div class="row">
        <select id="ad-role">
          <option value="admin">管理员</option>
          <option value="assistant">助理</option>
          <option value="super_admin">超级管理员</option>
        </select>
        <select id="ad-wh" multiple style="height:80px;">
          ${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}
        </select>
      </div>
      <div class="row" style="margin-top:8px;">
        <div style="flex:1 1 100%;">
          <label>后台功能</label>
          <div id="ad-feats" style="display:flex;flex-wrap:wrap;gap:10px;font-size:13px;color:#555;padding-top:4px;">
            ${ADMIN_MENU_FEATURES.map(([k,label]) => `<label style="display:flex;align-items:center;gap:4px;">
              <input type="checkbox" class="adm-feat" value="${k}" ${DEFAULT_ADMIN_FEATURES.includes(k) ? 'checked' : ''} /> ${label}
            </label>`).join('')}
          </div>
        </div>
      </div>
      <button id="btn-create-admin">创建管理员</button>
      <div id="admin-create-msg"></div>
    </div>
    <div class="card" style="box-shadow:none;padding:0;">
      <h2>管理员列表（${(admins||[]).length}）</h2>
      <div class="scroll">
        <table>
          <tr><th>姓名</th><th>手机</th><th>角色</th><th>负责仓库</th><th>后台功能</th><th>状态</th><th>创建时间</th><th>操作</th></tr>
          <tbody>${(admins||[]).map(a => `<tr>
            <td>${a.name || ''}</td>
            <td>${a.phone || ''}</td>
            <td>${a.role === 'super_admin' ? '超管' : a.role === 'admin' ? '管理员' : '助理'}</td>
            <td>${a.role === 'super_admin' ? '全部' : ((whByAdmin.get(a.id) || []).map(c => whName.get(c) || c).join('、') || '<span style="color:#999;">未分配</span>')}</td>
            <td>${a.role === 'super_admin' ? '全部' : (Array.from(featByAdmin.get(a.id) || []).map(k => (Object.fromEntries(ADMIN_MENU_FEATURES)[k] || k)).join('、') || '<span style="color:#999;">未配置</span>')}</td>
            <td>${a.status===1?'<span class="stat ok">启用</span>':'<span class="stat no">禁用</span>'}</td>
            <td>${a.created_at ? new Date(a.created_at).toLocaleString() : ''}</td>
            <td>
              <button class="small secondary" data-act="edit" data-id="${a.id}">修改</button>
              <button class="small secondary" data-act="toggle" data-id="${a.id}" data-enable="${a.status===1?'0':'1'}" data-name="${a.name||''}">${a.status===1?'禁用':'启用'}</button>
              <button class="small secondary" data-act="pwd" data-id="${a.id}" data-name="${a.name||''}">重置密码</button>
              ${isSuper() ? `<button class="small danger" data-act="del" data-id="${a.id}" data-name="${a.name||''}">删除</button>` : ''}
            </td>
          </tr>`).join('') || '<tr><td colspan="8">无数据</td></tr>'}</tbody>
        </table>
      </div>
    </div>
    <div id="admin-edit-panel"></div>`

  document.getElementById('btn-create-admin').onclick = async () => {
    const elLogin = document.getElementById('ad-login')
    const elName = document.getElementById('ad-name')
    const elPhone = document.getElementById('ad-phone')
    const elPwd = document.getElementById('ad-pwd')
    const elRole = document.getElementById('ad-role')
    const elWh = document.getElementById('ad-wh')
    const msgEl = document.getElementById('admin-create-msg')

    const login = (elLogin.value || '').trim()
    const name = (elName.value || '').trim()
    const phone = (elPhone?.value || '').trim()
    const pwd = elPwd.value || ''
    const role = elRole?.value || 'admin'
    const whSel = elWh ? Array.from(elWh.selectedOptions).map(o => o.value) : []
    const features = Array.from(document.querySelectorAll('#ad-feats .adm-feat:checked')).map(x => x.value)

    if (!login) { msgEl.innerHTML = ctx.msg('请填写登录名', false); return }
    if (!name) { msgEl.innerHTML = ctx.msg('请填写姓名', false); return }
    if (!pwd) { msgEl.innerHTML = ctx.msg('请填写初始密码', false); return }
    if (!/^[a-zA-Z0-9_]+$/.test(login)) {
      msgEl.innerHTML = ctx.msg('登录名只能用字母、数字、下划线', false); return
    }
    if (pwd.length < 6) { msgEl.innerHTML = ctx.msg('密码至少 6 位', false); return }
    if (role !== 'super_admin' && !whSel.length) {
      msgEl.innerHTML = ctx.msg('请选择负责仓库', false); return
    }
    if (role !== 'super_admin' && !features.length) {
      msgEl.innerHTML = ctx.msg('请选择后台功能', false); return
    }

    msgEl.innerHTML = ctx.msg('创建中...', true)

    const { data: { session } } = await ctx.supabase.auth.getSession()
    const res = await safeFetch(`/functions/v1/create-admin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`
      },
      body: JSON.stringify({ login_name: login, password: pwd, name, phone, role, warehouse_codes: whSel, features })
    })
    const json = await res.json()
    if (res.ok) {
      msgEl.innerHTML = ctx.msg(`创建成功，登录邮箱：${json.email}`, true)
      await logOp('create_admin', '管理员 ' + name, { role })
      renderTab('admins')
    } else {
      msgEl.innerHTML = ctx.msg(ctx.translateError(json.error || '创建失败'), false)
    }
  }

  v.querySelectorAll('button[data-act]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.id
      const act = b.dataset.act
      const nameAttr = b.dataset.name

      if (act === 'edit') {
        const a = admins.find(x => x.id === id)
        if (!a) return
        const panel = document.getElementById('admin-edit-panel')
        panel.innerHTML = `
          <div class="card" style="border:2px solid #1677ff;">
            <h2>修改管理员 · ${a.name||''}</h2>
            <div id="ae-msg"></div>
            <div class="row">
              <div><label>姓名 *</label><input id="ae-name" value="${a.name||''}" /></div>
              <div><label>手机</label><input id="ae-phone" value="${a.phone||''}" /></div>
              <div>
                <label>角色 *</label>
                <select id="ae-role">
                  <option value="admin" ${a.role==='admin'?'selected':''}>管理员</option>
                  <option value="assistant" ${a.role==='assistant'?'selected':''}>助理</option>
                  <option value="super_admin" ${a.role==='super_admin'?'selected':''}>超级管理员</option>
                </select>
              </div>
              ${isSuper() ? `<div style="flex:1 1 100%;">
                <label>负责仓库</label>
                <select id="ae-wh" multiple style="height:90px;">
                  ${(whs || []).map(w => `<option value="${w.warehouse_code}" ${(whByAdmin.get(a.id) || []).includes(w.warehouse_code) ? 'selected' : ''}>${w.warehouse_name || w.warehouse_code}</option>`).join('')}
                </select>
              </div>
              <div style="flex:1 1 100%;">
                <label>后台功能</label>
                <div id="ae-feats" style="display:flex;flex-wrap:wrap;gap:10px;font-size:13px;color:#555;padding-top:4px;">
                  ${ADMIN_MENU_FEATURES.map(([k, label]) => `<label style="display:flex;align-items:center;gap:4px;">
                    <input type="checkbox" class="ae-feat" value="${k}" ${Array.from(featByAdmin.get(a.id) || []).includes(k) ? 'checked' : ''} /> ${label}
                  </label>`).join('')}
                </div>
              </div>` : ''}
            </div>
            <button id="btn-ae-save">保存</button>
            <button class="secondary" id="btn-ae-cancel">取消</button>
          </div>`
        document.getElementById('btn-ae-cancel').onclick = () => panel.innerHTML = ''
        document.getElementById('btn-ae-save').onclick = async () => {
          const msgEl = document.getElementById('ae-msg')
          const name = document.getElementById('ae-name').value.trim()
          const phone = document.getElementById('ae-phone').value.trim()
          const role = document.getElementById('ae-role').value
          if (!name) { msgEl.innerHTML = ctx.msg('姓名为必填', false); return }
          if (!['admin','assistant','super_admin'].includes(role)) {
            msgEl.innerHTML = ctx.msg('角色不合法', false); return
          }
          let whSel = []
          let feats = []
          if (isSuper()) {
            whSel = Array.from(document.getElementById('ae-wh')?.selectedOptions || []).map(o => o.value)
            feats = Array.from(document.querySelectorAll('#ae-feats .ae-feat:checked')).map(x => x.value)
            if (role !== 'super_admin' && !whSel.length) {
              msgEl.innerHTML = ctx.msg('请选择负责仓库', false); return
            }
            if (role !== 'super_admin' && !feats.length) {
              msgEl.innerHTML = ctx.msg('请选择后台功能', false); return
            }
          }
          const { error } = await ctx.supabase.from('admin_users')
            .update({ name, phone: phone || null, role })
            .eq('id', id)
          if (error) {
            msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false); return
          }
          if (isSuper()) {
            const vendorCode = codeByAdmin.get(id)
            if (vendorCode) {
              await ctx.supabase.from('vendor_warehouse').delete().eq('vendor_id', id)
              if (whSel.length) {
                const { error: whErr } = await ctx.supabase.from('vendor_warehouse').insert(
                  whSel.map((wh, i) => ({
                    vendor_id: id,
                    vendor_code: vendorCode,
                    warehouse_code: wh,
                    is_default: i === 0,
                    features: feats
                  }))
                )
                if (whErr) {
                  msgEl.innerHTML = ctx.msg('仓库分配失败：' + whErr.message, false); return
                }
              }
            }
          }
          await logOp('update_admin', '管理员 ' + name, { fields: ['name','phone','role'], warehouse_codes: whSel, features: feats })
          alert('已保存')
          renderTab('admins')
        }
        return
      }

      if (act === 'toggle') {
        const enable = b.dataset.enable === '1'
        const action = enable ? '启用' : '禁用'
        if (id === ctx.currentUser.id) return alert('不能禁用自己的账号')
        if (!confirm(`确定${action}该管理员？`)) return
        const { data: { session } } = await ctx.supabase.auth.getSession()
        const res = await safeFetch(`/functions/v1/toggle-user-status`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({ user_id: id, account_type: 'admin', enable })
        })
        const json = await res.json()
        if (res.ok) {
          await logOp('toggle_admin', '管理员 ' + nameAttr, { enable })
          alert(`已${action}`)
          renderTab('admins')
        } else {
          alert(`${action}失败：` + ctx.translateError(json.error || '未知错误'))
        }
        return
      }

      if (act === 'pwd') {
        const pwd = prompt('输入新密码（至少 6 位）')
        if (!pwd || pwd.length < 6) return alert('密码太短')
        const { data: { session } } = await ctx.supabase.auth.getSession()
        const res = await safeFetch(`/functions/v1/reset-password`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({ user_id: id, new_password: pwd })
        })
        if (res.ok) {
          await logOp('reset_admin_pwd', '管理员 ' + nameAttr)
          alert('重置成功')
        } else {
          alert('重置失败，请重试')
        }
        return
      }

      if (act === 'del') {
        if (id === ctx.currentUser.id) return alert('不能删除自己')
        if (!confirm(`确定删除管理员「${nameAttr}」？`)) return

        // 先封禁 auth 账号，避免残留账号还能登录
        try {
          const { data: { session } } = await ctx.supabase.auth.getSession()
          await safeFetch(`/functions/v1/toggle-user-status`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({ user_id: id, account_type: 'admin', enable: false })
          })
        } catch (e) { console.warn('封禁管理员账号失败', e) }

        const { data: ret, error: rpcErr } = await ctx.supabase.rpc('admin_delete_user', { p_id: id })
        if (rpcErr) {
          // 函数未创建时回退：至少删业务记录
          const { error } = await ctx.supabase.from('admin_users').delete().eq('id', id)
          if (error) return alert(ctx.translateError(error.message))
          await ctx.supabase.from('vendor_profile').delete().eq('id', id)
          alert('已删除业务记录（auth 账号未清理，重建同登录名需先清理 auth.users）')
        } else {
          const r = Array.isArray(ret) ? ret[0] : ret
          alert((r && r.message) || '已删除')
        }
        await logOp('delete_admin', '管理员 ' + nameAttr)
        renderTab('admins')
      }
    }
  })
}

// ================= 6. 基础数据 =================
async function renderBase(v) {
  v.innerHTML = `
    <div class="tabs" id="base-tabs">
      <button data-t="wh" class="active">仓库</button>
      <button data-t="store">门店</button>
      <button data-t="product">商品主数据</button>
      <button data-t="deadline">提报时间段</button>
      <button data-t="holiday">节假日</button>
      <button data-t="bypass">强制放行</button>
      <button data-t="dock">月台产能配置</button> <!-- ★ 新增月台配置 -->
      <button data-t="dockmaster">码头管理</button>
    </div>
    <div id="base-view"></div>`
    
  document.querySelectorAll('#base-tabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#base-tabs button').forEach(x => x.classList.remove('active'))
      b.classList.add('active')
      renderBaseSub(b.dataset.t)
    }
  })
  renderBaseSub('wh')
}

async function renderBaseSub(key) {
  const v = document.getElementById('base-view')
  v.innerHTML = '加载中...'
  if (key === 'wh') return renderWh(v)
  if (key === 'store') return renderStore(v)
  if (key === 'product') return renderProduct(v)
  if (key === 'deadline') return renderDeadline(v)
  if (key === 'holiday') return renderHoliday(v)
  if (key === 'bypass') return renderBypass(v)
  if (key === 'dock') return renderDockCapacity(v) // ★ 新增路由
  if (key === 'dockmaster') return renderDockMaster(v) // ★ 码头主数据
}

// ===== 6.0 码头管理 =====
async function renderHFQr(v) {
  const allowed = (typeof isSuper === 'function' && isSuper()) || (ctx.adminWhs || []).includes('8108')
  if (!allowed) {
    v.innerHTML = '<p style="color:#666;">合肥仓签到二维码仅合肥仓管理员可见</p>'
    return
  }
  const url = 'https://bill.mahui.pw/hf/?wh=8108'
  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:16px;text-align:center;">
      <h2 style="margin:0 0 8px;">合肥冷链仓签到码</h2>
      <p style="font-size:13px;color:#666;margin-bottom:14px;">司机扫码，填写车牌、手机号、姓名即可签到排队。</p>
      <div id="hf-qr-wrap" style="position:relative;display:inline-block;padding:12px;background:#fff;border-radius:8px;">
        <div id="hf-qr"></div>
        <img src="./logo-rtmart.png" alt="大润发" style="position:absolute;left:50%;top:50%;width:46px;height:auto;transform:translate(-50%,-50%);background:#fff;padding:3px;border-radius:6px;" />
      </div>
      <div><input readonly value="${url}" style="margin-top:12px;font-size:12px;width:100%;max-width:360px;" onclick="this.select()" /></div>
      <button class="secondary" id="hf-qr-print" style="margin-top:10px;">打印二维码</button>
    </div>`
  const qr = document.getElementById('hf-qr')
  if (window.QRCode) {
    new window.QRCode(qr, { text: url, width: 260, height: 260, correctLevel: window.QRCode.CorrectLevel.H })
  } else {
    qr.innerHTML = `<img src="https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=${encodeURIComponent(url)}" />`
  }
  document.getElementById('hf-qr-print').onclick = () => window.print()
}

async function renderDockMaster(v) {
  const { data: whsAll } = await ctx.supabase.from('warehouse')
    .select('warehouse_code, warehouse_name').order('warehouse_code')
  const whs = accessibleWhs(whsAll)
  const { data: docks } = await ctx.supabase.from('dock')
    .select('*').order('warehouse_code').order('sort_order')
  const { data: receivers } = await ctx.supabase.from('dock_receiver')
    .select('*').order('status', { ascending: false }).order('id')
  const whName = new Map((whs || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:16px;margin-bottom:16px;">
      <h2>新增码头</h2>
      <div class="row" style="margin-bottom:12px;">
        <select id="dm-wh" style="flex:1;${singleWhStyle(whs)}">
          ${(whs || []).map(w => `<option value="${w.warehouse_code}">${w.warehouse_name || w.warehouse_code}</option>`).join('')}
        </select>
        <input id="dm-name" placeholder="码头名称，如 1号冷冻口" style="flex:1;" />
        <select id="dm-temp" style="flex:0 0 120px;">
          <option value="冷冻">冷冻</option>
          <option value="冷藏">冷藏</option>
          <option value="常温">常温</option>
        </select>
        <button id="dm-add" style="flex:0 0 90px;">保存</button>
      </div>
      <div id="dm-msg"></div>
    </div>
    <div class="card" style="box-shadow:none;padding:16px;">
      <h2>码头列表（${(docks || []).length}）</h2>
      <table>
        <tr><th>仓库</th><th>码头名称</th><th>温层</th><th>排序</th><th>状态</th><th>操作</th></tr>
        <tbody>${(docks || []).map(d => `<tr>
          <td>${whName.get(d.warehouse_code) || d.warehouse_code}</td><td><b>${d.dock_name}</b></td><td>${d.temp_layer || '-'}</td>
          <td>${d.sort_order || 0}</td><td>${d.status === 1 ? '启用' : '停用'}</td>
          <td><button class="small danger" data-del="${d.id}">删除</button></td>
        </tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:#999;">暂无码头</td></tr>'}</tbody>
      </table>
    </div>
    <div class="card" style="box-shadow:none;padding:16px;margin-top:16px;">
      <h2>收货员管理（扫码登录用）</h2>
      <div class="row" style="margin-bottom:12px;">
        <input id="rcv-name" placeholder="姓名" style="flex:1;" />
        <input id="rcv-phone" placeholder="手机号" style="flex:1;" />
        <select id="rcv-wh" style="flex:0 0 200px;">
          <option value="">请选择仓库</option>
          ${(whs || []).map(w => `<option value="${w.warehouse_code}">${w.warehouse_name || w.warehouse_code}</option>`).join('')}
        </select>
        <button id="rcv-add" style="flex:0 0 90px;">新增</button>
      </div>
      <div id="rcv-msg"></div>
      <table>
        <tr><th>姓名</th><th>手机号</th><th>负责仓库</th><th>状态</th><th>操作</th></tr>
        <tbody>${(receivers || []).map(r => `<tr>
          <td><b>${r.name}</b></td><td>${r.phone}</td><td>${whName.get(r.warehouse_code) || r.warehouse_code || '<span style="color:#999;">未分配</span>'}</td>
          <td>${r.status === 1 ? '启用' : '停用'}</td>
          <td>
            <button class="small secondary" data-rcv-toggle="${r.id}" data-status="${r.status}">${r.status === 1 ? '停用' : '启用'}</button>
            <button class="small danger" data-rcv-del="${r.id}">删除</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#999;">暂无收货员</td></tr>'}</tbody>
      </table>
    </div>`

  const msgEl = document.getElementById('dm-msg')
  document.getElementById('dm-add').onclick = async () => {
    const wh = document.getElementById('dm-wh').value
    const name = document.getElementById('dm-name').value.trim()
    const temp = document.getElementById('dm-temp').value
    if (!name) return msgEl.innerHTML = ctx.msg('请输入码头名称', false)
    const { error } = await ctx.supabase.from('dock').insert({
      warehouse_code: wh, dock_name: name, temp_layer: temp, sort_order: 0, status: 1
    })
    if (error) return msgEl.innerHTML = ctx.msg('新增失败：' + error.message, false)
    renderDockMaster(v)
  }

  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除该码头？')) return
      const { error } = await ctx.supabase.from('dock').delete().eq('id', b.dataset.del)
      if (error) return alert('删除失败：' + error.message)
      renderDockMaster(v)
    }
  })

  const rcvMsg = document.getElementById('rcv-msg')
  document.getElementById('rcv-add').onclick = async () => {
    const name = document.getElementById('rcv-name').value.trim()
    const phone = document.getElementById('rcv-phone').value.trim()
    const wh = document.getElementById('rcv-wh').value
    if (!name || !phone) return rcvMsg.innerHTML = ctx.msg('请填写姓名和手机号', false)
    if (!wh) return rcvMsg.innerHTML = ctx.msg('请选择负责仓库', false)
    const { error } = await ctx.supabase.from('dock_receiver').insert({
      name, phone, warehouse_code: wh, status: 1
    })
    if (error) return rcvMsg.innerHTML = ctx.msg('新增失败：' + error.message, false)
    renderDockMaster(v)
  }

  v.querySelectorAll('[data-rcv-toggle]').forEach(b => {
    b.onclick = async () => {
      const next = Number(b.dataset.status) === 1 ? 0 : 1
      const { error } = await ctx.supabase.from('dock_receiver').update({ status: next }).eq('id', b.dataset.rcvToggle)
      if (error) return alert('操作失败：' + error.message)
      renderDockMaster(v)
    }
  })

  v.querySelectorAll('[data-rcv-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除该收货员？')) return
      const { error } = await ctx.supabase.from('dock_receiver').delete().eq('id', b.dataset.rcvDel)
      if (error) return alert('删除失败：' + error.message)
      renderDockMaster(v)
    }
  })
}

// ===== 6.1 仓库 =====
async function renderWh(v) {
  const { data: whs } = await ctx.supabase.from('warehouse').select('*').order('warehouse_code')
  const list = whs || []

  // 把新仓库同步到管理后台顶部仓库选择器
  if (isSuper()) {
    const hs = document.getElementById('admin-wh')
    if (hs) {
      const active = list.filter(w => w.status === 1)
      hs.innerHTML = '<option value="">全部仓库</option>' + active.map(w =>
        `<option value="${w.warehouse_code}">${w.warehouse_name || w.warehouse_code}</option>`
      ).join('')
      const keep = active.some(w => w.warehouse_code === ctx.adminWarehouse) ? ctx.adminWarehouse : ''
      hs.value = keep
      ctx.adminWarehouse = keep
    }
  }

  let selectedCode = (ctx.adminWarehouse && list.some(w => w.warehouse_code === ctx.adminWarehouse))
    ? ctx.adminWarehouse
    : (list.length ? list[0].warehouse_code : null)

  const renderAll = async () => {
    const sel = list.find(w => w.warehouse_code === selectedCode)
    let locs = []
    let maps = []
    if (selectedCode) {
      const { data: l } = await ctx.supabase.from('location_config_detail').select('*').eq('warehouse_code', selectedCode).order('location_code')
      locs = l || []
      const { data: m } = await ctx.supabase.from('location_warehouse_map').select('*').eq('warehouse_code', selectedCode).order('location_code')
      maps = m || []
    }

    v.innerHTML = `
      <div class="card" style="box-shadow:none;padding:0 0 16px;">
        <h2>仓库</h2>
        <div class="row" style="align-items:center;margin-bottom:8px;">
          <span style="font-size:13px;color:#666;white-space:nowrap;">当前操作仓库</span>
          <select id="w-pick" style="flex:0 0 300px;margin:0;">
            ${list.map(w => `<option value="${w.warehouse_code}" ${w.warehouse_code === selectedCode ? 'selected' : ''}>${w.warehouse_name || w.warehouse_code}</option>`).join('')}
          </select>
          <span style="font-size:12px;color:#999;">切换后下方地址、仓位、映射一起切换</span>
        </div>
        <div class="row">
          <input id="w-code" placeholder="仓库代码 *" />
          <input id="w-name" placeholder="仓库名称 *" />
          <input id="w-region" placeholder="区域" />
          <button id="btn-w-add">新增</button>
        </div>
        <div id="w-msg"></div>
        <table>
          <tr><th>代码</th><th>名称</th><th>区域</th><th>默认门店</th><th>状态</th><th>操作</th></tr>
          <tbody>${list.map(r=>`<tr data-pick-wh="${r.warehouse_code}" style="cursor:pointer; ${r.warehouse_code===selectedCode?'background:#e6f4ff;':''}">
            <td><a href="javascript:;" style="color:#1677ff;">${r.warehouse_code}</a></td>
            <td>${r.warehouse_name}</td><td>${r.region||''}</td>
            <td>${r.default_store_code||'-'}</td>
            <td>${r.status===1?'启用':'停用'}</td>
            <td>${isSuper() ? `<button class="small secondary" data-copy-board="${r.warehouse_code}">看板链接</button> <button class="small danger" data-del-wh="${r.id}" data-code="${r.warehouse_code}">删除</button>` : ''}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="card" style="box-shadow:none;padding:0 0 16px;">
        <h2>仓库地址与签到范围${sel ? ' · ' + (sel.warehouse_name || sel.warehouse_code) : ''}</h2>
        <p style="font-size:12px;color:#888;margin-top:-8px;line-height:1.6;">
          司机自助签到时校验手机定位是否在该坐标半径内；未填经纬度的仓库暂不校验。默认半径 500 米。
        </p>
        <div class="row">
          <input id="w-addr" placeholder="仓库地址" value="${sel?.address || ''}" style="flex:2;" />
          <input id="w-lat" placeholder="纬度，如 36.651200" value="${sel?.latitude ?? ''}" />
          <input id="w-lng" placeholder="经度，如 117.120100" value="${sel?.longitude ?? ''}" />
          <input id="w-radius" type="number" min="50" placeholder="签到半径(米)" value="${sel?.geofence_radius ?? 500}" />
        </div>
        <div style="display:flex;gap:8px;">
          <button id="btn-w-geo">保存地址与范围</button>
          <button class="secondary" id="btn-w-locate">获取当前位置</button>
        </div>
        <div id="w-geo-msg"></div>
      </div>
      <div class="card" style="box-shadow:none;padding:0 0 16px;">
        <h2>当前仓库：${sel ? (sel.warehouse_name || sel.warehouse_code) : '未选择'}</h2>
        <div class="row">
          <input id="l-code" placeholder="仓位代码 *" />
          <input id="l-name" placeholder="仓位名称" />
          <button id="btn-l-add">新增仓位</button>
        </div>
        <div id="l-msg"></div>
        <table>
          <tr><th>仓位代码</th><th>名称</th><th>单据数</th><th>状态</th><th>操作</th></tr>
          <tbody>${locs.map(r=>`<tr>
            <td>${r.location_code}</td><td>${r.location_name||''}</td><td>${r.bill_count||0}</td>
            <td>${r.status===1?'启用':'停用'}</td>
            <td>${isSuper() ? `<button class="small danger" data-del-loc="${r.id}" data-code="${r.location_code}">删除</button>` : ''}</td>
          </tr>`).join('') || '<tr><td colspan="5">无数据</td></tr>'}</tbody>
        </table>
      </div>
      <div class="card" style="box-shadow:none;padding:0;">
        <h2>仓位映射（只读）</h2>
        <div class="scroll">
          <table>
            <tr><th>仓位代码</th><th>仓库代码</th><th>仓库名称</th><th>状态</th></tr>
            <tbody>${maps.map(r=>`<tr>
              <td>${r.location_code}</td><td>${r.warehouse_code}</td>
              <td>${r.warehouse_name||''}</td><td>${r.status===1?'启用':'停用'}</td>
            </tr>`).join('') || '<tr><td colspan="4">无数据</td></tr>'}</tbody>
          </table>
        </div>
      </div>`

    const pickWarehouse = (code) => {
      selectedCode = code
      ctx.adminWarehouse = code
      localStorage.setItem('admin_wh', code)
      const hs = document.getElementById('admin-wh')
      if (hs) hs.value = code
      renderAll()
    }

    v.querySelectorAll('[data-pick-wh]').forEach(a => {
      a.onclick = (e) => {
        if (e.target.closest('[data-del-wh]')) return
        pickWarehouse(a.dataset.pickWh)
      }
    })

    const pickSel = document.getElementById('w-pick')
    if (pickSel) pickSel.onchange = () => pickWarehouse(pickSel.value)

    document.getElementById('btn-w-add').onclick = async () => {
      const code = document.getElementById('w-code').value.trim()
      const name = document.getElementById('w-name').value.trim()
      const region = document.getElementById('w-region').value.trim() || null
      if (!code || !name) return
      const { error } = await ctx.supabase.from('warehouse').insert({ warehouse_code: code, warehouse_name: name, region })
      if (error) {
        document.getElementById('w-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
        return
      }
      await logOp('create_warehouse', '仓库 ' + code)
      ctx.adminWarehouse = code
      localStorage.setItem('admin_wh', code)
      alert('已新增仓库：' + code)
      renderWh(v)
    }

    document.getElementById('btn-w-geo').onclick = async () => {
      if (!selectedCode) return
      const msgEl2 = document.getElementById('w-geo-msg')
      const address = document.getElementById('w-addr').value.trim() || null
      const latRaw = document.getElementById('w-lat').value.trim()
      const lngRaw = document.getElementById('w-lng').value.trim()
      const radius = Number(document.getElementById('w-radius').value) || 500

      if ((!!latRaw) !== (!!lngRaw)) {
        msgEl2.innerHTML = ctx.msg('纬度和经度需要同时填写', false)
        return
      }
      const latitude = latRaw ? Number(latRaw) : null
      const longitude = lngRaw ? Number(lngRaw) : null
      if (latitude !== null && (isNaN(latitude) || latitude < -90 || latitude > 90)) {
        msgEl2.innerHTML = ctx.msg('纬度不合法', false); return
      }
      if (longitude !== null && (isNaN(longitude) || longitude < -180 || longitude > 180)) {
        msgEl2.innerHTML = ctx.msg('经度不合法', false); return
      }

      const { error } = await ctx.supabase.from('warehouse').update({
        address, latitude, longitude, geofence_radius: radius
      }).eq('warehouse_code', selectedCode)
      if (error) { msgEl2.innerHTML = ctx.msg('保存失败：' + error.message, false); return }

      if (sel) {
        sel.address = address
        sel.latitude = latitude
        sel.longitude = longitude
        sel.geofence_radius = radius
      }

      await logOp('update_warehouse_geo', '仓库 ' + selectedCode, { latitude, longitude, radius })
      msgEl2.innerHTML = ctx.msg('已保存', true)
    }

    document.getElementById('btn-w-locate').onclick = () => {
      const msgEl2 = document.getElementById('w-geo-msg')
      if (!navigator.geolocation) { msgEl2.innerHTML = ctx.msg('当前浏览器不支持定位', false); return }
      msgEl2.innerHTML = ctx.msg('正在获取当前位置...', true)
      navigator.geolocation.getCurrentPosition((p) => {
        document.getElementById('w-lat').value = p.coords.latitude.toFixed(6)
        document.getElementById('w-lng').value = p.coords.longitude.toFixed(6)
        msgEl2.innerHTML = ctx.msg('已填入当前位置，确认后点保存', true)
      }, (err) => {
        msgEl2.innerHTML = ctx.msg('定位失败：' + (err.message || '请允许定位权限'), false)
      }, { enableHighAccuracy: true, timeout: 15000 })
    }

    document.getElementById('btn-l-add').onclick = async () => {
      if (!selectedCode) return
      const code = document.getElementById('l-code').value.trim()
      const name = document.getElementById('l-name').value.trim() || null
      if (!code) return
      const { error } = await ctx.supabase.from('location_config').insert({ warehouse_code: selectedCode, location_code: code, location_name: name, created_by: ctx.operatorName })
      if (error) {
        document.getElementById('l-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
        return
      }
      await ctx.supabase.from('location_warehouse_map').insert({ location_code: code, warehouse_code: selectedCode, warehouse_name: sel?.warehouse_name || null })
      await logOp('create_location', '仓位 ' + selectedCode + '/' + code)
      document.getElementById('l-msg').innerHTML = ctx.msg('已新增', true)
      renderAll()
    }

    v.querySelectorAll('[data-copy-board]').forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation()
        const row = list.find(x => x.warehouse_code === b.dataset.copyBoard)
        if (!row?.board_token) return alert('该仓库还没有看板密钥，请刷新页面后重试')
        const url = location.origin + '/dock.html?wh=' +
          encodeURIComponent(row.warehouse_code) + '&k=' + encodeURIComponent(row.board_token) +
          '&n=' + encodeURIComponent(row.warehouse_name || '')
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(url)
            .then(() => alert('看板链接已复制：\n' + url))
            .catch(() => prompt('复制看板链接', url))
        } else {
          prompt('复制看板链接', url)
        }
      }
    })

    v.querySelectorAll('[data-del-wh]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.delWh
        const code = b.dataset.code
        const { data: cnt } = await ctx.supabase.from('location_config').select('id').eq('warehouse_code', code).limit(1)
        if (cnt && cnt.length) return alert('该仓库下还有仓位，请先删除仓位')
        if (!confirm('确定删除该仓库？')) return
        const { error } = await ctx.supabase.from('warehouse').delete().eq('id', id)
        if (error) return alert(ctx.translateError(error.message))
        await logOp('delete_warehouse', '仓库 ' + code)
        renderWh(v)
      }
    })

    v.querySelectorAll('[data-del-loc]').forEach(b => {
      b.onclick = async () => {
        const code = b.dataset.code
        if (!confirm('确定删除该仓位？')) return
        const { error } = await ctx.supabase.from('location_config').delete().eq('id', b.dataset.delLoc)
        if (error) return alert(ctx.translateError(error.message))
        await logOp('delete_location', '仓位 ' + code)
        renderAll()
      }
    })
  }

  renderAll()
}

// ===== 6.2 门店 =====
async function renderStore(v) {
  const { data: whsRaw } = await ctx.supabase.from('warehouse').select('*').eq('status', 1)
  const whs = accessibleWhs(whsRaw)
  const { data } = await ctx.supabase.from('store_config_detail').select('*')

  let currentPage = 0
  const pageSize = 20
  let keyword = ''

  v.innerHTML = `
    <div class="card" style="box-shadow:none; padding:16px;">
      <div class="row" style="margin-bottom:12px;">
        <select id="s-wh" style="flex:1; margin:0;${singleWhStyle(whs)}">
          ${isSuper() ? '<option value="">全部仓库</option>' : ''}
          ${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}
        </select>
        <input id="s-search" placeholder="搜索门店代码/名称" style="flex:2; margin:0;" value="${keyword}" />
        <button id="btn-s-search" class="secondary" style="flex:0 0 80px;">查询</button>
      </div>
      <div class="row" style="margin-bottom:16px; padding-bottom:16px; border-bottom:1px solid #eee;">
        <input id="s-code" placeholder="门店代码 *" style="flex:1; margin:0;" />
        <input id="s-name" placeholder="门店名称" style="flex:2; margin:0;" />
        <button id="btn-s-add" style="flex:0 0 100px;">新增</button>
      </div>
      <div id="s-msg"></div>
      
      <div class="scroll">
        <table>
          <tr><th>仓库</th><th>门店代码</th><th>名称</th><th>单据数</th><th>操作</th></tr>
          <tbody id="store-body"></tbody>
        </table>
      </div>
      <div id="store-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;"></div>
    </div>`

  const loadData = () => {
    const tbody = document.getElementById('store-body')
    if (!tbody) return

    const whFilter = document.getElementById('s-wh').value
    const kw = keyword.toLowerCase()

    const filtered = (data || []).filter(r => {
      if (whFilter && r.warehouse_code !== whFilter) return false
      if (kw) {
        const matchCode = (r.store_code || '').toLowerCase().includes(kw)
        const matchName = (r.store_name || '').toLowerCase().includes(kw)
        if (!matchCode && !matchName) return false
      }
      return true
    })

    const totalPages = Math.ceil(filtered.length / pageSize)
    const paginated = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

    tbody.innerHTML = paginated.map(r => `<tr>
      <td>${r.warehouse_name||''}</td><td>${r.store_code}</td><td>${r.store_name||''}</td>
      <td>${r.bill_count||0}</td>
      <td>${isSuper() ? `<button class="small danger" data-del="${r.id}" data-code="${r.store_code}">删除</button>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#999;">无匹配数据</td></tr>'

    const pageEl = document.getElementById('store-pagination')
    if (pageEl) {
      pageEl.innerHTML = `
        <span style="font-size:13px;color:#666;">共 ${filtered.length} 条记录，第 ${totalPages === 0 ? 0 : currentPage + 1} / ${totalPages} 页</span>
        <button class="secondary small" id="btn-s-prev" ${currentPage === 0 ? 'disabled' : ''} style="${currentPage === 0 ? 'opacity:0.5;' : ''}">上一页</button>
        <button class="secondary small" id="btn-s-next" ${currentPage >= totalPages - 1 ? 'disabled' : ''} style="${currentPage >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>
      `
      document.getElementById('btn-s-prev').onclick = () => { if (currentPage > 0) { currentPage--; loadData(); } }
      document.getElementById('btn-s-next').onclick = () => { if (currentPage < totalPages - 1) { currentPage++; loadData(); } }
    }

    v.querySelectorAll('[data-del]').forEach(b => {
      b.onclick = async () => {
        if (!confirm('确定删除？')) return
        const { error } = await ctx.supabase.from('store_config').delete().eq('id', b.dataset.del)
        if (error) return alert(ctx.translateError(error.message))
        await logOp('delete_store', '门店 ' + b.dataset.code)
        renderStore(v)
      }
    })
  }

  document.getElementById('btn-s-search').onclick = () => {
    keyword = document.getElementById('s-search').value.trim()
    currentPage = 0
    loadData()
  }
  document.getElementById('s-search').onkeydown = (e) => {
    if (e.key === 'Enter') document.getElementById('btn-s-search').click()
  }
  document.getElementById('s-wh').onchange = () => {
    currentPage = 0
    loadData()
  }

  document.getElementById('btn-s-add').onclick = async () => {
    const code = document.getElementById('s-code').value.trim()
    if (!code) return
    const { error } = await ctx.supabase.from('store_config').insert({
      warehouse_code: document.getElementById('s-wh').value || null,
      store_code: code,
      store_name: document.getElementById('s-name').value.trim() || null,
      created_by: ctx.operatorName
    })
    if (error) {
      document.getElementById('s-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    await logOp('create_store', '门店 ' + code)
    document.getElementById('s-msg').innerHTML = ctx.msg('已新增', true)
    renderStore(v)
  }

  loadData()
}

// ===== 6.3 商品主数据 =====
async function renderProduct(v) {
  const { data: whsRaw } = await ctx.supabase.from('warehouse').select('*').eq('status', 1)
  const whs = accessibleWhs(whsRaw)
  const whName = new Map((whsRaw || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>Excel 导入商品主数据</h2>
      <div class="row">
        <select id="p-wh" style="${singleWhStyle(whs)}">${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}</select>
        <input id="p-file" type="file" accept=".xlsx,.xls" />
        <button id="btn-p-import">导入</button>
      </div>
      <div id="p-msg"></div>
    </div>
    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>手动新增商品</h2>
      <div class="row">
        <select id="pm-wh">${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}</select>
        <input id="pm-code" placeholder="货号 *" />
        <input id="pm-vendor" placeholder="厂编 *" />
      </div>
      <div class="row">
        <input id="pm-name" placeholder="品名 *" />
        <input id="pm-spec" placeholder="规格 * (1*1*X)" />
      </div>
      <div class="row">
        <input id="pm-length" type="number" step="0.01" min="0.01" placeholder="长 (cm) *" />
        <input id="pm-width"  type="number" step="0.01" min="0.01" placeholder="宽 (cm) *" />
        <input id="pm-height" type="number" step="0.01" min="0.01" placeholder="高 (cm) *" />
        <input id="pm-weight" type="number" step="0.01" min="0.01" placeholder="重量 (kg) *" />
      </div>
      <button id="btn-pm-add">新增商品</button>
      <div id="pm-msg"></div>
    </div>
    
    <div class="card" style="box-shadow:none;padding:0;">
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; flex-wrap:wrap; gap:12px;">
        <div style="display:flex; align-items:center; gap:16px;">
          <h2 style="margin:0;">商品列表</h2>
          <label style="display:flex; align-items:center; gap:6px; font-size:13px; color:#cf1322; cursor:pointer; font-weight:bold;">
            <input type="checkbox" id="chk-invalid" style="width:auto; margin:0;" /> 仅显示资料不完善的商品
          </label>
        </div>
        <div style="display:flex; gap:8px;">
          <input id="prod-search" placeholder="搜索货号/品名/厂编" style="width:200px; margin:0;" />
          <button class="secondary" id="btn-prod-search">查询</button>
          <button class="secondary" id="btn-export-products" style="background:#f6ffed; border-color:#b7eb8f; color:#389e0d;">导出 Excel</button>
        </div>
      </div>
      <div class="scroll" style="max-height: calc(100vh - 500px);">
        <table>
          <tr><th>仓库</th><th>货号</th><th>商品名称</th><th>规格</th><th>长×宽×高</th><th>重量</th><th>默认厂编</th><th>操作</th></tr>
          <tbody id="prod-body">
            <tr><td colspan="8" style="text-align:center;color:#999;">加载中...</td></tr>
          </tbody>
        </table>
      </div>
      <div id="prod-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;"></div>
    </div>`

  let currentPage = 0
  const pageSize = 50
  let keyword = ''
  let onlyInvalid = false

  const loadProducts = async (page = 0) => {
    currentPage = page
    const prodBody = document.getElementById('prod-body')
    if (!prodBody) return
    prodBody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#999;">加载中...</td></tr>'
    
    let q = ctx.supabase.from('product_master').select('*', { count: 'exact' })
    if (keyword) {
      q = q.or(`product_code.ilike.%${keyword}%,product_name.ilike.%${keyword}%,default_vendor_code.ilike.%${keyword}%`)
    }
    if (onlyInvalid) {
      q = q.or('length.is.null,length.lte.0,width.is.null,width.lte.0,height.is.null,height.lte.0,weight.is.null,weight.lte.0')
    }

    const from = page * pageSize
    const to = from + pageSize - 1
    q = q.order('id', { ascending: false }).range(from, to)

    const { data, error, count } = await q
    
    const currentProdBody = document.getElementById('prod-body')
    if (!currentProdBody) return
    
    if (error) {
      currentProdBody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#cf1322;">加载失败：${error.message}</td></tr>`
      return
    }

    currentProdBody.innerHTML = (data || []).map(r => {
      const isSpecValid = r.spec && /^1\*1\*[1-9]\d*$/.test(String(r.spec).trim())
      const isSizeValid = r.length > 0 && r.width > 0 && r.height > 0 && r.weight > 0
      const isNameValid = r.product_name && r.product_name.trim() !== ''
      const invalid = !(isSpecValid && isSizeValid && isNameValid)

      return `<tr style="${invalid ? 'background:#fff1f0;' : ''}">
        <td>${whName.get(r.warehouse_code) || r.warehouse_code || ''}</td>
        <td>${r.product_code}</td>
        <td>${r.product_name||'<span style="color:#cf1322;">缺失</span>'}</td>
        <td>${r.spec||'<span style="color:#cf1322;">缺失</span>'}</td>
        <td>${r.length ?? '0'}×${r.width ?? '0'}×${r.height ?? '0'} cm</td>
        <td>${r.weight ?? '0'} kg</td>
        <td>${r.default_vendor_code||''}</td>
        <td>
          ${isSuper() ? `<button class="small danger" data-del="${r.id}" data-code="${r.product_code}">删除</button>` : ''}
        </td>
      </tr>`
    }).join('') || '<tr><td colspan="8" style="text-align:center;color:#999;">暂无数据</td></tr>'

    const totalPages = Math.ceil((count || 0) / pageSize)
    const pageEl = document.getElementById('prod-pagination')
    if (pageEl) {
      pageEl.innerHTML = `
        <span style="font-size:13px;color:#666;">共 ${count || 0} 条记录，第 ${totalPages === 0 ? 0 : page + 1} / ${totalPages} 页</span>
        <button class="secondary small" id="btn-page-prev" ${page === 0 ? 'disabled' : ''} style="${page === 0 ? 'opacity:0.5;' : ''}">上一页</button>
        <button class="secondary small" id="btn-page-next" ${page >= totalPages - 1 ? 'disabled' : ''} style="${page >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>
      `
      document.getElementById('btn-page-prev').onclick = () => { if (page > 0) loadProducts(page - 1) }
      document.getElementById('btn-page-next').onclick = () => { if (page < totalPages - 1) loadProducts(page + 1) }
    }
    
    v.querySelectorAll('[data-del]').forEach(b => {
      b.onclick = async () => {
        if (!confirm('确定删除？')) return
        const { error } = await ctx.supabase.from('product_master').delete().eq('id', b.dataset.del)
        if (error) return alert(ctx.translateError(error.message))
        await logOp('delete_product', '商品 ' + b.dataset.code)
        loadProducts(currentPage)
      }
    })
  }

  document.getElementById('chk-invalid').onchange = (e) => {
    onlyInvalid = e.target.checked
    loadProducts(0)
  }
  
  document.getElementById('btn-prod-search').onclick = () => {
    keyword = document.getElementById('prod-search').value.trim()
    loadProducts(0)
  }
  document.getElementById('prod-search').onkeydown = (e) => {
    if (e.key === 'Enter') document.getElementById('btn-prod-search').click()
  }

  document.getElementById('btn-export-products').onclick = async () => {
    try {
      let allProducts = []
      let page = 0
      let hasMore = true

      while(hasMore) {
        let q = ctx.supabase.from('product_master').select('*')
          .order('id', { ascending: false })
          .range(page * 1000, (page + 1) * 1000 - 1)
        
        if (keyword) {
          q = q.or(`product_code.ilike.%${keyword}%,product_name.ilike.%${keyword}%,default_vendor_code.ilike.%${keyword}%`)
        }
        if (onlyInvalid) {
          q = q.or('length.is.null,length.lte.0,width.is.null,width.lte.0,height.is.null,height.lte.0,weight.is.null,weight.lte.0')
        }

        const { data, error } = await q
        if (error) throw error

        if (data && data.length > 0) {
          allProducts = allProducts.concat(data)
          page++
          if (data.length < 1000) hasMore = false
        } else {
          hasMore = false
        }
      }

      if (!allProducts.length) return alert('无数据可导出')

      const listToExport = allProducts.map(r => ({
        '仓库代码': r.warehouse_code,
        '货号': r.product_code,
        '商品名称': r.product_name,
        '包装规格': r.spec,
        '长(cm)': r.length,
        '宽(cm)': r.width,
        '高(cm)': r.height,
        '重量(kg)': r.weight,
        '默认厂编': r.default_vendor_code
      }))

      const ws = XLSX.utils.json_to_sheet(listToExport)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '商品主数据')
      XLSX.writeFile(wb, `商品主数据_${new Date().getTime()}.xlsx`)
    } catch(e) {
      alert('导出失败：' + e.message)
    }
  }

  document.getElementById('btn-pm-add').onclick = async () => {
    const msgEl = document.getElementById('pm-msg')
    const wh     = document.getElementById('pm-wh').value
    const code   = document.getElementById('pm-code').value.trim()
    const vendor = document.getElementById('pm-vendor').value.trim()
    const name   = document.getElementById('pm-name').value.trim()
    const spec   = document.getElementById('pm-spec').value.trim()
    const length = document.getElementById('pm-length').value.trim()
    const width  = document.getElementById('pm-width').value.trim()
    const height = document.getElementById('pm-height').value.trim()
    const weight = document.getElementById('pm-weight').value.trim()

    if (!code || !vendor || !name) {
      msgEl.innerHTML = ctx.msg('货号、厂编、品名为必填', false); return
    }
    if (!/^\d+$/.test(code)) {
      msgEl.innerHTML = ctx.msg('货号必须是纯数字，不能包含字母或空格', false); return
    }
    if (!spec) {
      msgEl.innerHTML = ctx.msg('包装规格为必填', false); return
    }
    if (!isValidSpec(spec)) {
      msgEl.innerHTML = ctx.msg('包装规格格式错误，必须是 1*1*X（X 为正整数，如 1*1*24）', false); return
    }
    if (!length || !width || !height || !weight) {
      msgEl.innerHTML = ctx.msg(SIZE_EMPTY_MSG, false); return
    }
    const nums = [length, width, height, weight].map(v => Number(v))
    if (nums.some(v => isNaN(v) || v <= 0)) {
      msgEl.innerHTML = ctx.msg('长、宽、高、重量必须为正数', false); return
    }

    const { data: exist } = await ctx.supabase.from('product_master')
      .select('id').eq('warehouse_code', wh).eq('product_code', code).eq('default_vendor_code', vendor).maybeSingle()

    if (exist) {
      msgEl.innerHTML = ctx.msg(`同仓库「${wh}」同厂编「${vendor}」下货号「${code}」已存在`, false)
      return
    }

    const { error } = await ctx.supabase.from('product_master').insert({
      warehouse_code: wh, product_code: code, product_name: name, spec,
      length: Number(length), width: Number(width), height: Number(height), weight: Number(weight),
      default_vendor_code: vendor, default_owner_code: vendor
    })

    if (error) {
      msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false); return
    }
    await logOp('create_product', '商品 ' + code, { warehouse_code: wh, vendor })
    msgEl.innerHTML = ctx.msg('新增成功', true)
    
    document.getElementById('pm-code').value = ''
    document.getElementById('pm-name').value = ''
    document.getElementById('pm-spec').value = ''
    document.getElementById('pm-length').value = ''
    document.getElementById('pm-width').value = ''
    document.getElementById('pm-height').value = ''
    document.getElementById('pm-weight').value = ''
    
    loadProducts(0)
  }

  document.getElementById('btn-p-import').onclick = async () => {
    const file = document.getElementById('p-file').files[0]
    if (!file) return document.getElementById('p-msg').innerHTML = ctx.msg('请选择文件', false)
    const buf = await file.arrayBuffer()
    const wb = XLSX.read(buf)
    const ws = wb.Sheets[wb.SheetNames[0]]
    const rows = XLSX.utils.sheet_to_json(ws, { defval: '' })
    
    let hasInvalidCode = false
    let invalidCodeMsg = ''

    const products = rows.map((r, i) => {
      const codeStr = String(r['货号'] || r['商品代码'] || r['product_code'] || '').trim()
      if (codeStr && !/^\d+$/.test(codeStr)) {
        hasInvalidCode = true
        invalidCodeMsg = `第 ${i+2} 行的货号 [${codeStr}] 不是纯数字`
      }
      return {
        product_code: codeStr,
        product_name: r['商品名称'] || r['product_name'],
        spec: r['包装规格'] || r['spec'],
        length: r['长'] || r['length'],
        width: r['宽'] || r['width'],
        height: r['高'] || r['height'],
        weight: r['重量'] || r['weight'],
        default_vendor_code: r['默认厂编'] || r['default_vendor_code'],
        default_owner_code: r['默认货主'] || r['default_owner_code'],
        default_location_code: r['默认仓位'] || r['default_location_code'],
        default_logistics_mode: r['默认物流'] || r['default_logistics_mode'],
        store_code: r['门店代码'] || r['store_code'],
        store_name: r['门店名称'] || r['store_name']
      }
    }).filter(p => p.product_code)

    if (hasInvalidCode) {
      document.getElementById('p-msg').innerHTML = ctx.msg('导入失败：' + invalidCodeMsg, false)
      return
    }

    const { data: { session } } = await ctx.supabase.auth.getSession()
    const res = await safeFetch(`/functions/v1/import-products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.access_token}` },
      body: JSON.stringify({ warehouse_code: document.getElementById('p-wh').value, products })
    })
    const json = await res.json()
    if (res.ok) {
      let h = ctx.msg(`导入 ${json.count} 条`, true)
      if (json.fail_count > 0 && json.errors?.length) {
        h += `<div class="scroll" style="max-height:200px;font-size:12px;color:#cf1322;margin-top:8px;">
          <div style="margin-bottom:4px;">失败 ${json.fail_count} 条：</div>
          ${json.errors.map(e => `<div>${e}</div>`).join('')}
        </div>`
      }
      document.getElementById('p-msg').innerHTML = h
      loadProducts(0)
    } else {
      document.getElementById('p-msg').innerHTML = ctx.msg(ctx.translateError(json.error || '导入失败'), false)
    }
  }

  loadProducts(0)
}

// ===== 6.4 提报时间段 =====
async function renderDeadline(v) {
  const { data } = await ctx.supabase.from('deadline_config').select('*').order('id')
  const { data: whRows } = await ctx.supabase.from('warehouse').select('warehouse_code, warehouse_name')
  const whName = new Map((whRows || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))
  v.innerHTML = `
    <div class="row">
      <input id="d-vendor" placeholder="厂编（空=全部）" />
      <input id="d-wh" placeholder="仓库（空=全部）" />
      <select id="d-type"><option value="weekday">工作日</option><option value="weekend">周末</option><option value="all">全部</option></select>
      <input id="d-value" placeholder="如 07:00-15:00 *" />
      <button id="btn-d-add">新增</button>
    </div>
    <div id="d-msg"></div>
    <table><tr><th>厂编</th><th>仓库</th><th>日类型</th><th>时间段</th><th>操作</th></tr>
      <tbody>${(data||[]).map(r=>`<tr>
        <td>${r.vendor_code||'（全部）'}</td><td>${r.warehouse_code ? (whName.get(r.warehouse_code) || r.warehouse_code) : '（全部）'}</td>
        <td>${r.day_type === 'weekday' ? '工作日' : r.day_type === 'weekend' ? '周末' : '全部'}</td><td>${r.config_value}</td>
        <td>${isSuper() ? `<button class="small danger" data-del="${r.id}" data-value="${r.config_value}">删除</button>` : ''}</td>
      </tr>`).join('')}</tbody></table>`
  document.getElementById('btn-d-add').onclick = async () => {
    const configValue = document.getElementById('d-value').value.trim()
    if (!configValue) return
    const { error } = await ctx.supabase.from('deadline_config').insert({
      vendor_code: document.getElementById('d-vendor').value.trim() || null,
      warehouse_code: document.getElementById('d-wh').value.trim() || null,
      day_type: document.getElementById('d-type').value,
      config_value: configValue,
      updated_by: ctx.operatorName
    })
    if (error) {
      document.getElementById('d-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    await logOp('create_deadline', '提报时间段 ' + configValue)
    document.getElementById('d-msg').innerHTML = ctx.msg('已新增', true)
    renderBaseSub('deadline')
  }
  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除？')) return
      const { error } = await ctx.supabase.from('deadline_config').delete().eq('id', b.dataset.del)
      if (error) return alert(ctx.translateError(error.message))
      await logOp('delete_deadline', '提报时间段 ' + b.dataset.value)
      renderBaseSub('deadline')
    }
  })
}

// ===== 6.5 节假日 =====
async function renderHoliday(v) {
  const { data } = await ctx.supabase.from('holiday_config').select('*').order('holiday_date')
  v.innerHTML = `
    <div class="row">
      <input id="h-date" type="date" />
      <input id="h-desc" placeholder="说明" />
      <button id="btn-h-add">新增</button>
    </div>
    <div id="h-msg"></div>
    <table><tr><th>日期</th><th>说明</th><th>操作</th></tr>
      <tbody>${(data||[]).map(r=>`<tr>
        <td>${r.holiday_date}</td><td>${r.description||''}</td>
        <td>${isSuper() ? `<button class="small danger" data-del="${r.id}" data-date="${r.holiday_date}">删除</button>` : ''}</td>
      </tr>`).join('')}</tbody></table>`
  document.getElementById('btn-h-add').onclick = async () => {
    const date = document.getElementById('h-date').value
    if (!date) return
    const { error } = await ctx.supabase.from('holiday_config').insert({
      holiday_date: date,
      description: document.getElementById('h-desc').value.trim() || null
    })
    if (error) {
      document.getElementById('h-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    await logOp('create_holiday', '节假日 ' + date)
    document.getElementById('h-msg').innerHTML = ctx.msg('已新增', true)
    renderBaseSub('holiday')
  }
  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除？')) return
      const { error } = await ctx.supabase.from('holiday_config').delete().eq('id', b.dataset.del)
      if (error) return alert(ctx.translateError(error.message))
      await logOp('delete_holiday', '节假日 ' + b.dataset.date)
      renderBaseSub('holiday')
    }
  })
}

// ===== 6.6 强制放行 =====
async function renderBypass(v) {
  const { data } = await ctx.supabase.from('bypass_list').select('*').order('bypass_date', { ascending: false })
  const { data: whRows } = await ctx.supabase.from('warehouse').select('warehouse_code, warehouse_name')
  const whName = new Map((whRows || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))
  v.innerHTML = `
    <div class="row">
      <input id="b-vendor" placeholder="厂编 *" />
      <select id="b-wh">
        <option value="">全部仓库</option>
        ${(whRows || []).map(w => `<option value="${w.warehouse_code}">${w.warehouse_name || w.warehouse_code}</option>`).join('')}
      </select>
      <input id="b-date" type="date" />
      <input id="b-reason" placeholder="原因" />
      <button id="btn-b-add">新增</button>
    </div>
    <p style="font-size:12px;color:#888;margin:4px 0 12px;">强制放行从所选日期起生效，删除前一直有效。</p>
    <div id="b-msg"></div>
    <table><tr><th>厂编</th><th>仓库</th><th>日期</th><th>原因</th><th>操作</th></tr>
      <tbody>${(data||[]).map(r=>`<tr>
        <td>${r.vendor_code}</td><td>${r.warehouse_code ? (whName.get(r.warehouse_code) || r.warehouse_code) : '（全部）'}</td>
        <td>${r.bypass_date}</td><td>${r.reason||''}</td>
        <td>${isSuper() ? `<button class="small danger" data-del="${r.id}" data-vendor="${r.vendor_code}" data-date="${r.bypass_date}">删除</button>` : ''}</td>
      </tr>`).join('')}</tbody></table>`
  document.getElementById('btn-b-add').onclick = async () => {
    const vendor = document.getElementById('b-vendor').value.trim()
    const date = document.getElementById('b-date').value
    if (!vendor || !date) return
    const { error } = await ctx.supabase.from('bypass_list').insert({
      vendor_code: vendor,
      warehouse_code: document.getElementById('b-wh').value || null,
      bypass_date: date,
      reason: document.getElementById('b-reason').value.trim() || null,
      created_by: ctx.operatorName
    })
    if (error) {
      document.getElementById('b-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    await logOp('create_bypass', '强制放行 ' + vendor, { bypass_date: date })
    document.getElementById('b-msg').innerHTML = ctx.msg('已新增', true)
    renderBaseSub('bypass')
  }
  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除？')) return
      const { error } = await ctx.supabase.from('bypass_list').delete().eq('id', b.dataset.del)
      if (error) return alert(ctx.translateError(error.message))
      await logOp('delete_bypass', '强制放行 ' + b.dataset.vendor, { bypass_date: b.dataset.date })
      renderBaseSub('bypass')
    }
  })
}

// ================= 7. 日志 =================
async function renderLogs(v) {
  const { data: whRows } = await ctx.supabase.from('warehouse')
    .select('warehouse_code, warehouse_name').eq('status', 1).order('warehouse_code')
  const whName = new Map((whRows || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))
  let logWh = ctx.adminWarehouse || ''
  const accessible = new Set(
    ctx.adminWhs && ctx.adminWhs.length ? ctx.adminWhs : (whRows || []).map(w => w.warehouse_code)
  )
  const whOptions = (whRows || []).filter(w => isSuper() || accessible.has(w.warehouse_code))

  let opsQuery = ctx.supabase.from('operation_log').select('*').order('id', { ascending: false }).limit(200)
  if (logWh) opsQuery = opsQuery.eq('warehouse_code', logWh)
  const { data: ops } = await opsQuery

  let editsQuery = ctx.supabase.from('vendor_edit_log').select('*').order('id', { ascending: false }).limit(200)
  if (logWh) {
    const { data: vwCodes } = await ctx.supabase.from('vendor_warehouse')
      .select('vendor_code').eq('warehouse_code', logWh)
    const codes = Array.from(new Set((vwCodes || []).map(x => x.vendor_code).filter(Boolean)))
    editsQuery = codes.length ? editsQuery.in('vendor_code', codes) : null
  }
  const edits = editsQuery ? ((await editsQuery).data || []) : []

  v.innerHTML = `
    <div class="row" style="margin-bottom:12px;align-items:center;">
      <label style="flex:0 0 auto;">仓库</label>
      <select id="log-wh" style="flex:0 0 240px;margin:0;">
        ${isSuper() ? `<option value="">全部仓库</option>` : ''}
        ${whOptions.map(w => `<option value="${w.warehouse_code}" ${w.warehouse_code === logWh ? 'selected' : ''}>${w.warehouse_name || w.warehouse_code}</option>`).join('')}
      </select>
      <span style="font-size:12px;color:#999;">切换仓库后，各日志按所选仓库过滤</span>
    </div>
    <div class="tabs" id="log-tabs">
      ${isHfAdminOnly()
        ? `<button data-t="ledger" class="active">排队日志</button>`
        : `<button data-t="op" class="active">操作日志</button>
           <button data-t="edit">厂商修改记录</button>
           <button data-t="batch">导出批次</button>
           <button data-t="ledger">排队日志</button>
           <button data-t="queue">操作流水</button>`}
    </div>
    <div id="log-view"></div>`

  document.getElementById('log-wh').onchange = (e) => {
    ctx.adminWarehouse = e.target.value
    localStorage.setItem('admin_wh', ctx.adminWarehouse)
    const hdr = document.getElementById('admin-wh')
    if (hdr) hdr.value = ctx.adminWarehouse
    renderLogs(v)
  }

  const renderOp = () => {
    document.getElementById('log-view').innerHTML = `
      <div class="scroll">
        <table>
          <tr><th>操作时间</th><th>仓库</th><th>操作用户</th><th>操作动作</th><th>目标对象</th><th>详细内容</th></tr>
          <tbody>${(ops||[]).map(r=>`<tr>
            <td>${new Date(r.created_at).toLocaleString()}</td>
            <td>${r.warehouse_code ? (whName.get(r.warehouse_code) || r.warehouse_code) : '全部'}</td>
            <td>${r.operator_name||''}</td>
            <td>${ACTION_CN[r.action] || r.action || ''}</td>
            <td>${r.target||''}</td>
            <td><button class="small secondary" data-detail="${r.id}">查看详情</button></td>
          </tr>`).join('') || '<tr><td colspan="6">暂无数据</td></tr>'}</tbody>
        </table>
      </div>
      <div id="log-detail-panel"></div>`

    document.querySelectorAll('[data-detail]').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.detail)
        const r = (ops||[]).find(x => x.id === id)
        if (!r) return
        const d = r.detail || {}
        let html = `<div class="card" style="margin-top:12px;border:2px solid #1677ff;">
          <h2>日志详情 · ${ACTION_CN[r.action] || r.action}</h2>
          <p style="font-size:13px;color:#666;margin-bottom:8px;">
            操作用户：${r.operator_name||''} ｜ 仓库：${r.warehouse_code ? (whName.get(r.warehouse_code) || r.warehouse_code) : '全部'} ｜ 目标对象：${r.target||''} ｜ 操作时间：${new Date(r.created_at).toLocaleString()}
          </p>`

        if (Array.isArray(d.success_list) || Array.isArray(d.failed_list)) {
          html += `<div style="margin-bottom:8px;"><strong>成功 ${d.success || 0} 条：</strong>
            ${(d.success_list||[]).join(', ') || '无'}</div>`
          html += `<div><strong>失败 ${d.failed || 0} 条：</strong>`
          if ((d.failed_list||[]).length) {
            html += `<table style="margin-top:6px;"><tr><th>厂编</th><th>失败原因</th></tr>
              ${d.failed_list.map(f => `<tr><td>${f.vendor_code||''}</td><td style="color:#cf1322;">${f.error||''}</td></tr>`).join('')}
            </table>`
          } else {
            html += ' 无'
          }
          html += '</div>'
        } else {
          html += `<pre style="font-size:12px;background:#fafafa;padding:8px;border-radius:4px;overflow:auto;">${JSON.stringify(d, null, 2)}</pre>`
        }

        html += `<button class="secondary" id="btn-close-detail" style="margin-top:8px;">关闭</button></div>`
        document.getElementById('log-detail-panel').innerHTML = html
        document.getElementById('btn-close-detail').onclick = () => {
          document.getElementById('log-detail-panel').innerHTML = ''
        }
      }
    })
  }

  const renderEdit = () => {
    document.getElementById('log-view').innerHTML = `
      <div class="scroll">
        <table>
          <tr><th>修改时间</th><th>单据ID</th><th>厂编</th><th>修改字段</th><th>操作</th></tr>
          <tbody>${(edits||[]).map(r=>`<tr>
            <td>${new Date(r.created_at).toLocaleString()}</td>
            <td>${r.bill_id}</td>
            <td>${r.vendor_code||''}</td>
            <td style="font-size:11px;">${(r.changed_fields||[]).join(', ')}</td>
            <td><button class="small secondary" data-detail="${r.id}">查看详情</button></td>
          </tr>`).join('') || '<tr><td colspan="5">暂无数据</td></tr>'}</tbody>
        </table>
      </div>`

    document.querySelectorAll('[data-detail]').forEach(btn => {
      btn.onclick = () => {
        const id = Number(btn.dataset.detail)
        const r = (edits||[]).find(x => x.id === id)
        if (!r) return
        const before = r.before_data || {}
        const after = r.after_data || {}
        const fields = r.changed_fields || []
        let html = `<div class="card" style="margin-top:12px;"><h2>修改详情（单据 #${r.bill_id}）</h2><table>
          <tr><th>字段名</th><th>修改前</th><th>修改后</th></tr>`
        fields.forEach(f => {
          html += `<tr>
            <td>${f}</td>
            <td style="color:#cf1322;">${JSON.stringify(before[f] ?? '')}</td>
            <td style="color:#389e0d;">${JSON.stringify(after[f] ?? '')}</td>
          </tr>`
        })
        html += `</table></div>`
        document.getElementById('log-view').insertAdjacentHTML('beforeend', html)
      }
    })
  }

  const renderBatch = () => {
    let currentPage = 0
    const pageSize = 20
    let keyword = ''

    document.getElementById('log-view').innerHTML = `
      <div class="row" style="margin-bottom:12px;">
        <input id="batch-search" placeholder="搜索批次号/仓库代码" style="flex:2; margin:0;" value="${keyword}" />
        <button id="btn-batch-search" class="secondary" style="flex:0 0 80px;">查询</button>
      </div>
      <div class="scroll">
        <table>
          <tr><th>批次号</th><th>仓库</th><th>开始日期</th><th>结束日期</th><th>类型</th><th>条数</th><th>操作人</th><th>时间</th></tr>
          <tbody id="batch-body"></tbody>
        </table>
      </div>
      <div id="batch-pagination" style="display:flex; justify-content:flex-end; align-items:center; margin-top:12px; gap:12px;"></div>`

    const loadBatches = async (page = 0) => {
      currentPage = page
      const tbody = document.getElementById('batch-body')
      if (!tbody) return
      tbody.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#999;">加载中...</td></tr>'

      let q = ctx.supabase.from('export_batch_detail').select('*', { count: 'exact' })
      if (logWh) q = q.eq('warehouse_code', logWh)
      if (keyword) {
        q = q.or(`batch_no.ilike.%${keyword}%,warehouse_code.ilike.%${keyword}%`)
      }

      const from = currentPage * pageSize
      const to = from + pageSize - 1
      q = q.order('id', { ascending: false }).range(from, to)

      const { data, error, count } = await q

      if (error) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:#cf1322;">加载失败：${error.message}</td></tr>`
        return
      }

      tbody.innerHTML = (data||[]).map(r=>`<tr>
        <td>${r.batch_no}</td><td>${whName.get(r.warehouse_code) || r.warehouse_code || ''}</td>
        <td>${r.start_date||''}</td><td>${r.end_date||''}</td>
        <td>${r.bill_type||''}</td>
        <td>${r.bill_count_snapshot ?? r.count ?? 0}（实际 ${r.actual_count||0}）</td>
        <td>${r.operator||''}</td>
        <td>${new Date(r.created_at).toLocaleString()}</td>
      </tr>`).join('') || '<tr><td colspan="8" style="text-align:center;color:#999;">暂无数据</td></tr>'

      const totalPages = Math.ceil((count || 0) / pageSize)
      const pageEl = document.getElementById('batch-pagination')
      if (pageEl) {
        pageEl.innerHTML = `
          <span style="font-size:13px;color:#666;">共 ${count || 0} 条记录，第 ${totalPages === 0 ? 0 : currentPage + 1} / ${totalPages} 页</span>
          <button class="secondary small" id="btn-batch-prev" ${currentPage === 0 ? 'disabled' : ''} style="${currentPage === 0 ? 'opacity:0.5;' : ''}">上一页</button>
          <button class="secondary small" id="btn-batch-next" ${currentPage >= totalPages - 1 ? 'disabled' : ''} style="${currentPage >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>
        `
        document.getElementById('btn-batch-prev').onclick = () => { if (currentPage > 0) loadBatches(currentPage - 1) }
        document.getElementById('btn-batch-next').onclick = () => { if (currentPage < totalPages - 1) loadBatches(currentPage + 1) }
      }
    }

    document.getElementById('btn-batch-search').onclick = () => {
      keyword = document.getElementById('batch-search').value.trim()
      loadBatches(0)
    }
    document.getElementById('batch-search').onkeydown = (e) => {
      if (e.key === 'Enter') document.getElementById('btn-batch-search').click()
    }

    loadBatches(0)
  }

  const renderQueueLog = async () => {
    const el = document.getElementById('log-view')
    el.innerHTML = '<p style="color:#999;">加载中...</p>'
    let q = ctx.supabase.from('dock_queue_log')
      .select('*').order('created_at', { ascending: false }).limit(200)
    if (logWh) {
      const { data: bos } = await ctx.supabase.from('bill_order')
        .select('appointment_code').eq('warehouse_code', logWh)
        .not('appointment_code', 'is', null).order('id', { ascending: false }).limit(1000)
      const codes = Array.from(new Set((bos || []).map(x => x.appointment_code).filter(Boolean)))
      q = q.in('appointment_code', codes.length ? codes : ['__none__'])
    }
    const { data, error } = await q
    if (error) {
      el.innerHTML = `<p style="color:#cf1322;">加载失败：${error.message}</p>`
      return
    }
    const ACTION = { checkin: '签到', call: '叫车', done: '完成收货', reject: '拒收', release: '释放码头' }
    el.innerHTML = `
      <div class="scroll">
        <table>
          <tr><th>时间</th><th>动作</th><th>预约码</th><th>码头</th><th>操作人</th></tr>
          <tbody>${(data || []).map(r => `<tr>
            <td>${new Date(r.created_at).toLocaleString()}</td>
            <td>${ACTION[r.action] || r.action}</td>
            <td>${r.appointment_code || '-'}</td>
            <td>${r.dock || '-'}</td>
            <td>${r.operator || '-'}</td>
          </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#999;">暂无数据</td></tr>'}</tbody>
        </table>
      </div>`
  }

  const renderQueueLedger = async () => {
    const el = document.getElementById('log-view')
    const bjNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }))
    const todayStr = `${bjNow.getFullYear()}-${String(bjNow.getMonth() + 1).padStart(2, '0')}-${String(bjNow.getDate()).padStart(2, '0')}`
    let queryFrom = todayStr
    let queryTo = todayStr
    let search = ''
    let statusFilter = 'all'
    let lateOnly = false
    let groups = []
    let filtered = []
    let page = 0
    const pageSize = 20

    el.innerHTML = `
      <div class="row" style="margin-bottom:12px;align-items:center;">
        <input id="ledger-from" type="date" value="${todayStr}" style="flex:0 0 150px;margin:0;" />
        <span style="font-size:13px;color:#666;">至</span>
        <input id="ledger-to" type="date" value="${todayStr}" style="flex:0 0 150px;margin:0;" />
        <input id="ledger-search" placeholder="厂编 / 厂商 / 司机 / 手机号 / 预约码" style="flex:1;margin:0;" />
        <select id="ledger-status" style="flex:0 0 120px;margin:0;">
          <option value="all">全部状态</option>
          <option value="pending">待签到</option>
          <option value="waiting">排队中</option>
          <option value="calling">叫车中</option>
          <option value="rejected">已拒收</option>
          <option value="done">已完成</option>
        </select>
        <label style="font-size:13px;color:#666;white-space:nowrap;"><input type="checkbox" id="ledger-late" style="width:14px;height:14px;margin:0 4px 0 0;vertical-align:middle;" />只看迟到/超时</label>
        <button class="secondary" id="btn-ledger-search" style="flex:0 0 80px;">查询</button>
        <button class="secondary" id="btn-ledger-export" style="flex:0 0 110px;">导出 Excel</button>
      </div>
      <div id="ledger-msg" style="font-size:13px;color:#666;margin-bottom:8px;"></div>
      <div class="scroll">
        <table>
          <tr>
            <th>厂编</th><th>厂商名称</th><th>名称</th><th>预约码</th><th>车次</th>
            <th>仓库</th><th>到仓日</th><th>预约时间</th><th>签到时间</th><th>迟到</th>
            <th>叫车时间</th><th>结束时间</th><th>码头</th><th>状态</th><th>箱数</th><th>用时</th>
          </tr>
          <tbody id="ledger-body"><tr><td colspan="16" style="text-align:center;color:#999;">加载中...</td></tr></tbody>
        </table>
      </div>
      <div id="ledger-pagination" style="display:flex;justify-content:flex-end;align-items:center;gap:12px;margin-top:12px;"></div>`

    const fmtTime = (t) => t
      ? new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
      : '—'
    const slotEnd = (d, s) => {
      const m = String(s || '').match(/-(\d{1,2}):(\d{2})/)
      if (!m || !d) return null
      return new Date(`${d}T${String(m[1]).padStart(2, '0')}:${m[2]}:00+08:00`)
    }
    const lateInfo = (g) => {
      let lateMin = 0
      let noShow = false
      for (const r of g.rows) {
        const end = slotEnd(r.arrival_date, r.arrival_time_slot)
        if (!end) continue
        if (r.check_in_time) {
          const ci = new Date(r.check_in_time)
          if (ci > end) lateMin = Math.max(lateMin, Math.round((ci - end) / 60000))
        } else if (r.queue_status === 'pending' && new Date() > end) {
          noShow = true
        }
      }
      return { lateMin, noShow }
    }
    const STATUS = { pending: '待签到', waiting: '排队中', calling: '叫车中', rejected: '已拒收', done: '已完成' }

    const apply = () => {
      const kw = search.trim().toLowerCase()
      filtered = groups.filter(g => {
        if (ctx.adminWarehouse && g.warehouse !== ctx.adminWarehouse) return false
        if (statusFilter !== 'all' && g.status !== statusFilter) return false
        const li = lateInfo(g)
        if (lateOnly && !(li.lateMin > 0 || li.noShow)) return false
        if (!kw) return true
        const hay = [
          Array.from(g.vendorCodes).join(' '),
          Array.from(g.vendors).join(' '),
          g.driver, g.phone,
          Array.from(g.codes).join(' ')
        ].join(' ').toLowerCase()
        return hay.includes(kw)
      })
      page = 0
      renderRows()
    }

    const renderRows = () => {
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
      if (page >= totalPages) page = totalPages - 1
      const slice = filtered.slice(page * pageSize, page * pageSize + pageSize)
      const body = document.getElementById('ledger-body')
      body.innerHTML = slice.map(g => {
        const li = lateInfo(g)
        const lateText = g.status === 'rejected' ? '已拒收' : li.noShow ? '未签到超时' : li.lateMin > 0 ? `迟到 ${li.lateMin} 分` : (g.status === 'pending' ? '待签到' : '准点')
        const lateColor = g.status === 'rejected' ? '#cf1322' : li.noShow ? '#cf1322' : li.lateMin > 0 ? '#d46b08' : (g.status === 'pending' ? '#999' : '#389e0d')
        const codes = Array.from(g.codes)
        const slotText = Array.from(g.slots).join('、') || '—'
        const used = g.done && g.checkIn ? Math.max(0, Math.round((new Date(g.done) - new Date(g.checkIn)) / 60000)) + ' 分' : '—'
        return `<tr>
          <td>${Array.from(g.vendorCodes).join('、') || '-'}</td>
          <td>${Array.from(g.vendors).join('、') || '-'}</td>
          <td>${g.driver || '-'}<br><span style="font-size:12px;color:#999;">${g.phone || ''}</span></td>
          <td>${codes[0] || '-'}${codes.length > 1 ? `<br><span style="font-size:12px;color:#1677ff;">同车 ${codes.length} 个码</span>` : ''}</td>
          <td>第 ${g.truckSeq} 车</td>
          <td>${whName.get(g.warehouse) || g.warehouse || '-'}</td>
          <td>${g.date || '-'}</td>
          <td>${slotText}</td>
          <td>${fmtTime(g.checkIn)}</td>
          <td style="color:${lateColor};">${lateText}</td>
          <td>${fmtTime(g.call)}</td>
          <td>${fmtTime(g.done)}</td>
          <td>${g.dock || '-'}</td>
          <td>${STATUS[g.status] || g.status}</td>
          <td>${g.boxes}</td>
          <td>${used}</td>
        </tr>`
      }).join('') || '<tr><td colspan="16" style="text-align:center;color:#999;">暂无数据</td></tr>'

      const pageEl = document.getElementById('ledger-pagination')
      pageEl.innerHTML = `
        <span style="font-size:13px;color:#666;">共 ${filtered.length} 车，第 ${page + 1} / ${totalPages} 页</span>
        <button class="secondary small" id="ledger-prev" ${page === 0 ? 'disabled' : ''} style="${page === 0 ? 'opacity:0.5;' : ''}">上一页</button>
        <button class="secondary small" id="ledger-next" ${page >= totalPages - 1 ? 'disabled' : ''} style="${page >= totalPages - 1 ? 'opacity:0.5;' : ''}">下一页</button>`
      document.getElementById('ledger-prev').onclick = () => { if (page > 0) { page--; renderRows() } }
      document.getElementById('ledger-next').onclick = () => { if (page + 1 < totalPages) { page++; renderRows() } }
    }

    const load = async () => {
      const msg = document.getElementById('ledger-msg')
      const from = document.getElementById('ledger-from').value || todayStr
      const to = document.getElementById('ledger-to').value || todayStr
      queryFrom = from
      queryTo = to
      search = document.getElementById('ledger-search').value || ''
      statusFilter = document.getElementById('ledger-status').value || 'all'
      lateOnly = document.getElementById('ledger-late').checked
      msg.innerText = '加载中...'
      const { data, error } = await ctx.supabase.from('bill_order')
        .select('appointment_code, vehicle_key, vendor_code, vendor_name, driver_name, driver_phone, warehouse_code, arrival_date, arrival_time_slot, box_qty, queue_status, check_in_time, call_time, done_time, assigned_dock, truck_seq')
        .gte('arrival_date', from)
        .lte('arrival_date', to)
        .not('appointment_code', 'is', null)
        .order('arrival_date', { ascending: true })
        .limit(5000)
      if (error) {
        msg.innerHTML = `<span style="color:#cf1322;">加载失败：${error.message}</span>`
        return
      }
      const map = new Map()
      const rank = { done: 0, pending: 1, waiting: 2, calling: 3, rejected: 4 }
      ;(data || []).forEach(r => {
        const key = r.vehicle_key || ('AP|' + r.appointment_code)
        let g = map.get(key)
        if (!g) {
          g = {
            key,
            codes: new Set(), vendors: new Set(), vendorCodes: new Set(),
            driver: r.driver_name || '', phone: r.driver_phone || '',
            warehouse: r.warehouse_code || '', date: r.arrival_date || '',
            slots: new Set(), boxes: 0, status: 'done',
            checkIn: null, call: null, done: null, dock: null,
            truckSeq: Number(r.truck_seq) || 1, rows: []
          }
          map.set(key, g)
        }
        g.rows.push(r)
        if (r.appointment_code) g.codes.add(r.appointment_code)
        if (r.vendor_name) g.vendors.add(r.vendor_name)
        if (r.vendor_code) g.vendorCodes.add(r.vendor_code)
        if (r.arrival_time_slot) g.slots.add(r.arrival_time_slot)
        g.boxes += Number(r.box_qty) || 0
        if ((rank[r.queue_status] || 0) > (rank[g.status] || 0)) g.status = r.queue_status
        if (r.check_in_time && (!g.checkIn || new Date(r.check_in_time) < new Date(g.checkIn))) g.checkIn = r.check_in_time
        if (r.call_time && (!g.call || new Date(r.call_time) > new Date(g.call))) g.call = r.call_time
        if (r.done_time && (!g.done || new Date(r.done_time) > new Date(g.done))) g.done = r.done_time
        if (r.assigned_dock) g.dock = r.assigned_dock
        if (r.truck_seq && Number(r.truck_seq) > 1) g.truckSeq = Number(r.truck_seq)
      })
      groups = Array.from(map.values()).sort((a, b) => {
        const da = a.date + (Array.from(a.slots)[0] || '')
        const db = b.date + (Array.from(b.slots)[0] || '')
        return da.localeCompare(db)
      })
      msg.innerText = `共 ${groups.length} 车（最多显示 5000 条明细）`
      apply()
    }

    document.getElementById('btn-ledger-search').onclick = load
    document.getElementById('ledger-search').onkeydown = (e) => { if (e.key === 'Enter') load() }

    document.getElementById('btn-ledger-export').onclick = () => {
      if (!window.XLSX) return alert('Excel 组件未加载')
      if (!filtered.length) return alert('没有可导出的数据')
      const rows = filtered.map(g => {
        const li = lateInfo(g)
        const codes = Array.from(g.codes)
        const lateText = g.status === 'rejected' ? '已拒收' : li.noShow ? '未签到超时' : li.lateMin > 0 ? `迟到 ${li.lateMin} 分` : (g.status === 'pending' ? '待签到' : '准点')
        const used = g.done && g.checkIn ? Math.max(0, Math.round((new Date(g.done) - new Date(g.checkIn)) / 60000)) + ' 分' : ''
        return {
          '厂编': Array.from(g.vendorCodes).join('、'),
          '厂商名称': Array.from(g.vendors).join('、'),
          '名称': g.driver + ' ' + g.phone,
          '预约码': codes.join('、'),
          '车次': '第 ' + g.truckSeq + ' 车',
          '仓库': whName.get(g.warehouse) || g.warehouse,
          '到仓日': g.date,
          '预约时间': Array.from(g.slots).join('、'),
          '签到时间': fmtTime(g.checkIn),
          '迟到': lateText,
          '叫车时间': fmtTime(g.call),
          '结束时间': fmtTime(g.done),
          '码头': g.dock || '',
          '状态': STATUS[g.status] || g.status,
          '箱数': g.boxes,
          '用时': used
        }
      })
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, '车辆台账')
      XLSX.writeFile(wb, `车辆台账_${queryFrom}_${queryTo}.xlsx`)
    }

    load()
  }


  document.querySelectorAll('#log-tabs button').forEach(b => {
    b.onclick = () => {
      document.querySelectorAll('#log-tabs button').forEach(x => x.classList.remove('active'))
      b.classList.add('active')
      if (b.dataset.t === 'op') renderOp()
      else if (b.dataset.t === 'edit') renderEdit()
      else if (b.dataset.t === 'queue') renderQueueLog()
      else if (b.dataset.t === 'ledger') renderQueueLedger()
      else renderBatch()
    }
  })

  if (isHfAdminOnly()) renderQueueLedger()
  else renderOp()
}

// ================= 8. 系统配置 =================
const CONFIG_CN = {
  app_version: '系统版本',
  app_name: '系统名称',
  release_notes: '更新说明',
  release_date: '发布日期',
  maintenance_mode: '维护模式',
  cleanup_days: '清理保留天数',
  cleanup_time: '清理执行时间',
  dingtalk_qc_webhook: '钉钉质检推送 Webhook',
  dingtalk_qc_secret: '钉钉质检推送 Secret',
  dingtalk_qc_push_time: '钉钉推送时间',
  cleanup_qc_days: '质检清理保留天数'
}

function formatConfigValue(key, val) {
  if (key === 'maintenance_mode') return val === 'true' ? '开启' : '关闭'
  if (key === 'cleanup_days') return (val || '') + ' 天'
  if (key === 'cleanup_time') return '每天 ' + (val || '')
  return val || ''
}

async function renderSys(v) {
  const { data: cfgs } = await ctx.supabase.from('system_config').select('*').order('config_key')
  const { data: vers } = await ctx.supabase.from('version_history').select('*').order('id', { ascending: false }).limit(50)

  const cfgMap = {}
  ;(cfgs||[]).forEach(x => cfgMap[x.config_key] = x.config_value)
  
  const cleanupDays = cfgMap.cleanup_days || '7'
  const cleanupTime = cfgMap.cleanup_time || '03:00'
  const isMaintenance = cfgMap.maintenance_mode === 'true'
  
  let dingConfigs = []
  try {
    if (cfgMap.dingtalk_qc_multi_configs) {
      dingConfigs = JSON.parse(cfgMap.dingtalk_qc_multi_configs)
    }
  } catch(e) {}
  if (dingConfigs.length === 0 && cfgMap.dingtalk_qc_webhook) {
    dingConfigs.push({ name: '默认群', webhook: cfgMap.dingtalk_qc_webhook, secret: cfgMap.dingtalk_qc_secret || '' })
  }
  const dingTime = cfgMap.dingtalk_qc_push_time || '08:00'

  const hiddenKeys = ['maintenance_mode', 'dingtalk_qc_webhook', 'dingtalk_qc_secret', 'dingtalk_qc_multi_configs']
  const displayCfgs = (cfgs || []).filter(c => !hiddenKeys.includes(c.config_key))

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:0 0 16px; ${isMaintenance ? 'border:2px solid #ff4d4f;' : ''}">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div>
          <h2 style="margin:0; color:${isMaintenance ? '#cf1322' : '#333'};">
            维护模式：${isMaintenance ? '⚠️ 已开启（全站拦截）' : '正常运行中'}
          </h2>
          <p style="font-size:12px;color:#666;margin-top:8px;">
            开启后，所有正在进行操作的账号将被强制踢出，并无法提交任何单据。
          </p>
        </div>
        <button id="btn-toggle-maintenance" style="${isMaintenance ? 'background:#389e0d;' : 'background:#ff4d4f;'}">
          ${isMaintenance ? '关闭维护模式' : '开启维护模式'}
        </button>
      </div>
      <div id="maintenance-msg" style="margin-top:12px;"></div>
    </div>

    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>系统配置（手动修改）</h2>
      <div class="row">
        <input id="c-key" placeholder="配置键 *" style="flex:1;" />
        <input id="c-val" placeholder="配置值" style="flex:2;" />
        <button id="btn-c-save" style="flex:0 0 100px;">保存</button>
      </div>
      <div id="c-msg"></div>
      
      <div class="scroll" style="max-height: 400px; overflow: auto;">
        <table>
          <tr><th>配置项</th><th>值</th><th>更新时间</th><th>操作</th></tr>
          <tbody>${displayCfgs.map(r=>`<tr>
            <td style="white-space:nowrap;">${CONFIG_CN[r.config_key] || r.config_key}</td>
            <td style="max-width:300px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${r.config_value || ''}">
              ${formatConfigValue(r.config_key, r.config_value)}
            </td>
            <td style="white-space:nowrap;">${new Date(r.updated_at).toLocaleString()}</td>
            <td style="white-space:nowrap;">
              <button class="small secondary" data-copy="${r.config_value || ''}" style="margin-right:4px;">复制</button>
              ${isSuper() ? `<button class="small danger" data-del="${r.id}" data-key="${r.config_key}">删除</button>` : ''}
            </td>
          </tr>`).join('')}</tbody>
        </table>
      </div>
    </div>

    <div class="card" style="box-shadow:none;padding:0 0 16px;border:2px dashed #91caff;">
      <h2>钉钉质检推送配置（仅超管）</h2>
      <p style="font-size:12px;color:#666;margin:8px 0;">
        配置每日质检报告的推送时间与多个钉钉群。不填写加签 Secret 则不启用加签。
      </p>
      
      <div class="row" style="margin-bottom:12px;">
        <div>
          <label>每日推送时间 *</label>
          <input id="ding-time" type="time" value="${dingTime}" />
        </div>
      </div>

      <table style="width:100%; margin-bottom:12px;">
        <thead>
          <tr>
            <th style="width:20%;">群名称 (必填)</th>
            <th style="width:45%;">Webhook 地址 (必填)</th>
            <th style="width:25%;">加签 Secret (选填)</th>
            <th style="width:10%; text-align:center;">操作</th>
          </tr>
        </thead>
        <tbody id="ding-config-body">
          ${dingConfigs.map(c => `
            <tr>
              <td><input type="text" class="ding-name" value="${c.name||''}" placeholder="如：质检一区群" style="width:100%; padding:6px;" /></td>
              <td><input type="text" class="ding-webhook" value="${c.webhook||''}" placeholder="https://oapi.dingtalk.com/..." style="width:100%; padding:6px;" /></td>
              <td><input type="text" class="ding-secret" value="${c.secret||''}" placeholder="SECxxx" style="width:100%; padding:6px;" /></td>
              <td style="text-align:center;"><button class="small danger btn-del-ding" style="padding:6px 12px;">删除</button></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      
      <button id="btn-add-ding" class="secondary" style="margin-bottom:16px; border-style:dashed;">+ 添加一个钉钉群</button>
      <div id="ding-msg"></div>
      <button id="btn-save-ding" ${isSuper() ? '' : 'disabled'}>保存钉钉配置</button>
    </div>

    <div class="card" style="box-shadow:none;padding:0 0 16px;border:2px dashed #91caff;">
      <h2>定时清理配置（仅超管）</h2>
      <p style="font-size:12px;color:#666;margin:8px 0;">
        清理 <strong>${cleanupDays}</strong> 天前已导出单据及相关记录；每天 <strong>${cleanupTime}</strong> 执行。
      </p>
      <div class="row">
        <div>
          <label>保留天数（1–365）</label>
          <input id="cleanup-days" type="number" min="1" max="365" value="${cleanupDays}" />
        </div>
        <div>
          <label>每天执行时间</label>
          <input id="cleanup-time" type="time" value="${cleanupTime}" />
        </div>
      </div>
      <button id="btn-save-cleanup" ${isSuper() ? '' : 'disabled'}>保存（立即生效）</button>
      <div id="cleanup-msg"></div>
    </div>
    
    <div class="card" style="box-shadow:none;padding:0;">
      <details>
        <summary style="cursor:pointer;font-size:16px;font-weight:600;padding:8px 0;">版本历史（点击展开）</summary>
        <div style="margin-top:12px;">
          <div class="row">
            <input id="v-version" placeholder="版本号 *" style="flex:1;" />
            <input id="v-notes" placeholder="更新说明" style="flex:2;" />
            <button id="btn-v-add" style="flex:0 0 100px;">新增</button>
          </div>
          <div id="v-msg"></div>
          <table><tr><th>版本</th><th>说明</th><th>发布时间</th></tr>
            <tbody>${(vers||[]).map(r=>`<tr>
              <td>${r.version}</td><td>${r.notes||''}</td>
              <td>${new Date(r.released_at).toLocaleString()}</td>
            </tr>`).join('')}</tbody></table>
        </div>
      </details>
    </div>`

  document.getElementById('btn-toggle-maintenance').onclick = async () => {
    const newStatus = isMaintenance ? 'false' : 'true'
    const action = isMaintenance ? '关闭' : '开启'
    if (!confirm(`确定要${action}维护模式吗？\n\n开启会强制踢出所有在线用户！`)) return

    const msgEl = document.getElementById('maintenance-msg')
    msgEl.innerHTML = ctx.msg('切换中...', true)

    const { error } = await ctx.supabase.from('system_config')
      .upsert({ config_key: 'maintenance_mode', config_value: newStatus, updated_by: ctx.operatorName }, { onConflict: 'config_key' })
    
    if (error) {
      msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    
    await logOp('save_system_config', `维护模式-${action}`, { value: newStatus })
    renderTab('sys')
  }

  const dingBody = document.getElementById('ding-config-body')
  
  document.getElementById('btn-add-ding').onclick = () => {
    const tr = document.createElement('tr')
    tr.innerHTML = `
      <td><input type="text" class="ding-name" placeholder="如：质检二区群" style="width:100%; padding:6px;" /></td>
      <td><input type="text" class="ding-webhook" placeholder="https://oapi.dingtalk.com/..." style="width:100%; padding:6px;" /></td>
      <td><input type="text" class="ding-secret" placeholder="SECxxx" style="width:100%; padding:6px;" /></td>
      <td style="text-align:center;"><button class="small danger btn-del-ding" style="padding:6px 12px;">删除</button></td>
    `
    dingBody.appendChild(tr)
    bindDelDing()
  }

  const bindDelDing = () => {
    dingBody.querySelectorAll('.btn-del-ding').forEach(btn => {
      btn.onclick = () => btn.closest('tr').remove()
    })
  }
  bindDelDing()

  document.getElementById('btn-save-ding').onclick = async () => {
    if (!isSuper()) return alert('只有超级管理员可以修改')
    const time = document.getElementById('ding-time').value
    const msgEl = document.getElementById('ding-msg')
    
    if (!time) return msgEl.innerHTML = ctx.msg('请选择推送时间', false)

    const rows = dingBody.querySelectorAll('tr')
    const configs = []
    let hasError = false

    rows.forEach(tr => {
      const name = tr.querySelector('.ding-name').value.trim()
      const webhook = tr.querySelector('.ding-webhook').value.trim()
      const secret = tr.querySelector('.ding-secret').value.trim()

      if (name || webhook || secret) {
        if (!name || !webhook) hasError = true
        if (!webhook.startsWith('https://oapi.dingtalk.com')) hasError = true
        configs.push({ name, webhook, secret })
      }
    })

    if (hasError) return msgEl.innerHTML = ctx.msg('群名称与 Webhook 为必填，且 Webhook 必须以 https://oapi.dingtalk.com 开头', false)

    msgEl.innerHTML = ctx.msg('保存中...', true)

    const upserts = [
      { config_key: 'dingtalk_qc_multi_configs', config_value: JSON.stringify(configs), updated_by: ctx.operatorName },
      { config_key: 'dingtalk_qc_push_time', config_value: time, updated_by: ctx.operatorName }
    ]

    const { error } = await ctx.supabase.from('system_config').upsert(upserts, { onConflict: 'config_key' })
    if (error) return msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false)

    const { error: rpcErr } = await ctx.supabase.rpc('reschedule_dingtalk_qc_push', { p_time: time })
    if (rpcErr) {
      console.warn('刷新定时器失败', rpcErr)
      msgEl.innerHTML = ctx.msg('配置已保存，但定时器刷新失败，请手动检查数据库 cron 任务', false)
    } else {
      msgEl.innerHTML = ctx.msg('保存成功，定时任务已更新生效', true)
    }

    await logOp('save_system_config', '钉钉多群推送配置', { count: configs.length, time })
    setTimeout(() => renderTab('sys'), 1000)
  }

  document.getElementById('btn-save-cleanup').onclick = async () => {
    if (!isSuper()) return alert('只有超级管理员可以修改')
    const d = Number(document.getElementById('cleanup-days').value)
    const t = document.getElementById('cleanup-time').value
    if (!d || d < 1 || d > 365) {
      return document.getElementById('cleanup-msg').innerHTML = ctx.msg('天数需在 1–365', false)
    }
    if (!t) {
      return document.getElementById('cleanup-msg').innerHTML = ctx.msg('请选择时间', false)
    }

    const msgEl = document.getElementById('cleanup-msg')
    msgEl.innerHTML = ctx.msg('保存中...', true)

    const { error } = await ctx.supabase.rpc('save_cleanup_config', { p_days: d, p_time: t })
    if (error) {
      msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }

    const { error: rpcErr } = await ctx.supabase.rpc('reschedule_cleanup_job', { p_time: t })
    if (rpcErr) {
      console.warn('刷新清理定时器失败', rpcErr)
      msgEl.innerHTML = ctx.msg('天数已保存，但定时器刷新失败，请检查日志', false)
    } else {
      msgEl.innerHTML = ctx.msg('保存成功，清理任务执行时间已更新', true)
    }

    await logOp('save_cleanup_config', '清理配置', { days: d, time: t })
    setTimeout(() => renderTab('sys'), 1000)
  }

  document.getElementById('btn-c-save').onclick = async () => {
    const key = document.getElementById('c-key').value.trim()
    const val = document.getElementById('c-val').value
    if (!key) return
    const { error } = await ctx.supabase.from('system_config')
      .upsert({ config_key: key, config_value: val, updated_by: ctx.operatorName }, { onConflict: 'config_key' })
    if (error) {
      document.getElementById('c-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    await logOp('save_system_config', '配置 ' + (CONFIG_CN[key] || key), { value: val })
    document.getElementById('c-msg').innerHTML = ctx.msg('已保存', true)
    renderTab('sys')
  }

  document.getElementById('btn-v-add').onclick = async () => {
    const version = document.getElementById('v-version').value.trim()
    if (!version) return
    const { error } = await ctx.supabase.from('version_history').insert({
      version,
      notes: document.getElementById('v-notes').value.trim() || null,
      released_by: ctx.operatorName
    })
    if (error) {
      document.getElementById('v-msg').innerHTML = ctx.msg(ctx.translateError(error.message), false)
      return
    }
    await logOp('add_version', '版本 ' + version)
    document.getElementById('v-msg').innerHTML = ctx.msg('已新增', true)
    renderTab('sys')
  }

  v.querySelectorAll('[data-copy]').forEach(b => {
    b.onclick = () => {
      const val = b.dataset.copy
      if (!val) return alert('值为空')
      navigator.clipboard.writeText(val).then(() => {
        alert('已复制到剪贴板')
      }).catch(err => {
        alert('复制失败，请手动选择复制')
      })
    }
  })

  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除？')) return
      const { error } = await ctx.supabase.from('system_config').delete().eq('id', b.dataset.del)
      if (error) return alert(ctx.translateError(error.message))
      await logOp('delete_system_config', '配置 ' + (CONFIG_CN[b.dataset.key] || b.dataset.key))
      renderTab('sys')
    }
  })
}

// ================= 9. 公告管理 =================
async function renderAnnouncements(v) {
  if (!isSuper()) return v.innerHTML = ctx.msg('仅超级管理员可查看公告管理', false)

  const { data: anns } = await ctx.supabase.from('announcement').select('*').order('id', { ascending: false })
  const { count: totalUsers } = await ctx.supabase.from('vendor_profile').select('*', { count: 'exact', head: true }).in('account_type', ['vendor', 'logistics']).eq('status', 1)
  const { data: allReads } = await ctx.supabase.from('announcement_read').select('announcement_id, vendor_code')
  const { data: annWhs } = await ctx.supabase.from('warehouse')
    .select('warehouse_code, warehouse_name').eq('status', 1).order('warehouse_code')
  const annWhLabel = new Map((annWhs || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))
  const { data: annVendors } = await ctx.supabase.from('vendor_warehouse').select('vendor_id, warehouse_code')
  const { data: annActive } = await ctx.supabase.from('vendor_profile')
    .select('id').in('account_type', ['vendor', 'logistics']).eq('status', 1)
  const annActiveSet = new Set((annActive || []).map(x => x.id))
  const whUserCount = {}
  ;(annVendors || []).forEach(r => {
    if (annActiveSet.has(r.vendor_id)) whUserCount[r.warehouse_code] = (whUserCount[r.warehouse_code] || 0) + 1
  })

  const readMap = {}
  ;(allReads || []).forEach(r => {
    (readMap[r.announcement_id] ||= []).push(r.vendor_code)
  })

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:0 0 16px;">
      <h2>发布新公告</h2>
      <div id="ann-msg"></div>
      <div class="row" style="margin-bottom:12px;">
        <div style="flex:1;">
          <label>公告范围 *</label>
          <select id="ann-wh">
            <option value="">全部仓库</option>
            ${(annWhs || []).map(w => `<option value="${w.warehouse_code}">${w.warehouse_name || w.warehouse_code}</option>`).join('')}
          </select>
        </div>
      </div>
      <input id="ann-title" placeholder="公告标题 *" style="width:100%;margin-bottom:12px;" />
      <textarea id="ann-content" placeholder="公告内容 *" rows="4" style="width:100%;padding:10px;border:1px solid #ddd;border-radius:4px;font-family:inherit;margin-bottom:12px;resize:vertical;"></textarea>
      <button id="btn-publish-ann" style="background:#1677ff;color:#fff;">发布公告</button>
    </div>
    <div class="card" style="box-shadow:none;padding:0;">
      <h2>历史公告列表</h2>
      <div class="scroll">
        <table>
          <tr><th>发布时间</th><th>公告范围</th><th>标题</th><th>状态</th><th>已读统计</th><th>操作</th></tr>
          <tbody>${(anns||[]).map(a => {
            const readCount = (readMap[a.id] || []).length
            const isActive = a.status === 'active'
            const target = a.warehouse_code ? (whUserCount[a.warehouse_code] || 0) : (totalUsers || 0)
            return `<tr>
              <td>${new Date(a.created_at).toLocaleString()}</td>
              <td>${a.warehouse_code ? (annWhLabel.get(a.warehouse_code) || a.warehouse_code) : '全部仓库'}</td>
              <td>${a.title}</td>
              <td>${isActive ? '<span class="stat ok">生效中</span>' : '<span class="stat no" style="background:#f5f5f5;color:#999;">已下线</span>'}</td>
              <td>${readCount} / ${target} 人</td>
              <td>
                <button class="small secondary" data-view="${a.id}" data-title="${a.title}">已读名单</button>
                ${isActive ? `<button class="small danger" data-del="${a.id}">下线</button>` : ''}
              </td>
            </tr>`
          }).join('') || '<tr><td colspan="6" style="text-align:center;color:#999;">暂无公告</td></tr>'}</tbody>
        </table>
      </div>
    </div>
    <div id="ann-modal"></div>`

  document.getElementById('btn-publish-ann').onclick = async () => {
    const title = document.getElementById('ann-title').value.trim()
    const content = document.getElementById('ann-content').value.trim()
    const msgEl = document.getElementById('ann-msg')
    
    if (!title || !content) return msgEl.innerHTML = ctx.msg('标题和内容为必填', false)
    
    msgEl.innerHTML = ctx.msg('发布中...', true)
    const annWh = document.getElementById('ann-wh')?.value || ''
    const { error } = await ctx.supabase.from('announcement').insert({
      title, content, created_by: ctx.operatorName, warehouse_code: annWh || null
    })
    
    if (error) return msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false)
    
    await logOp('publish_announcement', '发布公告 ' + title, { warehouse_code: annWh || null })
    msgEl.innerHTML = ctx.msg('发布成功', true)
    setTimeout(() => renderTab('ann'), 800)
  }

  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定要将此公告下线吗？下线后用户登录不再弹出。')) return
      const { error } = await ctx.supabase.from('announcement').update({ status: 'archived' }).eq('id', b.dataset.del)
      if (error) return alert(ctx.translateError(error.message))
      await logOp('archive_announcement', '下线公告 ID ' + b.dataset.del)
      renderTab('ann')
    }
  })

  v.querySelectorAll('[data-view]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.view
      const title = b.dataset.title
      const modal = document.getElementById('ann-modal')
      
      const { data: vps } = await ctx.supabase.from('vendor_profile')
        .select('vendor_code, vendor_name, account_type')
        .in('account_type', ['vendor', 'logistics'])
        .eq('status', 1)
        .order('account_type')
        .order('vendor_code')
        
      const readCodes = new Set(readMap[id] || [])
      const unread = (vps || []).filter(v => !readCodes.has(v.vendor_code))
      const read = (vps || []).filter(v => readCodes.has(v.vendor_code))

      modal.innerHTML = `
        <div style="position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;">
          <div style="background:#fff;border-radius:8px;padding:24px;max-width:700px;width:90%;max-height:80vh;display:flex;flex-direction:column;">
            <h2 style="margin-bottom:16px;">公告已读名单 · ${title}</h2>
            <div style="flex:1;overflow:auto;display:flex;gap:16px;">
              <div style="flex:1;">
                <h3 style="color:#389e0d;margin-bottom:8px;">已读 (${read.length})</h3>
                <div style="font-size:13px;background:#f6ffed;border:1px solid #b7eb8f;padding:8px;border-radius:4px;height:350px;overflow-y:auto;">
                  ${read.map(v => `<div style="padding:4px 0;border-bottom:1px dashed #d9f7be;">[${v.account_type === 'vendor' ? '厂商' : '物流'}] ${v.vendor_code} - ${v.vendor_name||''}</div>`).join('') || '无'}
                </div>
              </div>
              <div style="flex:1;">
                <h3 style="color:#cf1322;margin-bottom:8px;">未读 (${unread.length})</h3>
                <div style="font-size:13px;background:#fff2f0;border:1px solid #ffccc7;padding:8px;border-radius:4px;height:350px;overflow-y:auto;">
                  ${unread.map(v => `<div style="padding:4px 0;border-bottom:1px dashed #ffa39e;">[${v.account_type === 'vendor' ? '厂商' : '物流'}] ${v.vendor_code} - ${v.vendor_name||''}</div>`).join('') || '无'}
                </div>
              </div>
            </div>
            <div style="margin-top:16px;text-align:right;">
              <button class="secondary" onclick="document.getElementById('ann-modal').innerHTML=''">关闭</button>
            </div>
          </div>
        </div>`
    }
  })
}

// ===== 6.7 月台产能配置 =====
async function renderDockCapacity(v) {
  const { data: whsRaw } = await ctx.supabase.from('warehouse').select('*').eq('status', 1)
  const whs = accessibleWhs(whsRaw)
  const { data: list } = await ctx.supabase.from('dock_capacity').select('*').order('warehouse_code').order('start_time')
  const whName = new Map((whsRaw || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))

  const hhmm = (t) => {
    const m = String(t || '').match(/^(\d{1,2}):(\d{2})/)
    return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''
  }

  v.innerHTML = `
    <div class="card" style="box-shadow:none;padding:16px; margin-bottom:16px;">
      <h2>新增月台产能配置</h2>
      <div class="row" style="margin-bottom:12px;">
        <select id="dk-wh" style="flex:1;${singleWhStyle(whs)}">
          ${(whs||[]).map(w=>`<option value="${w.warehouse_code}">${w.warehouse_name}</option>`).join('')}
        </select>
        <select id="dk-daytype" style="flex:1;">
          <option value="all">全部日期</option>
          <option value="weekday">仅工作日</option>
          <option value="weekend">仅周末</option>
        </select>
      </div>
      <div class="row" style="margin-bottom:12px;">
        <div><label>开始时间 *</label><input id="dk-start" type="time" value="08:00" /></div>
        <div><label>结束时间 *</label><input id="dk-end" type="time" value="10:00" /></div>
        <div><label>最大接收(箱) *</label><input id="dk-max" type="number" min="1" value="1000" /></div>
      </div>
      <button id="btn-dk-add">保存配置</button>
      <div id="dk-msg" style="margin-top:12px;"></div>
    </div>
    
    <div class="card" style="box-shadow:none;padding:16px;">
      <h2>产能配置列表</h2>
      <div class="scroll">
        <table>
          <tr><th>仓库</th><th>日期类型</th><th>时间段</th><th>最大接收量(箱)</th><th>操作</th></tr>
          <tbody>
            ${(list||[]).map(r => `<tr>
              <td>${whName.get(r.warehouse_code) || r.warehouse_code}</td>
              <td>${r.day_type === 'all' ? '全部' : r.day_type === 'weekday' ? '工作日' : '周末'}</td>
              <td>${hhmm(r.start_time)} - ${hhmm(r.end_time)}</td>
              <td style="font-weight:bold; color:#1677ff;">${r.max_boxes}</td>
              <td style="white-space:nowrap;">
                <button class="small secondary" data-edit="${r.id}" data-start="${hhmm(r.start_time)}" data-end="${hhmm(r.end_time)}" data-max="${r.max_boxes}">编辑</button>
                ${isSuper() ? `<button class="small danger" data-del="${r.id}" style="margin-left:6px;">删除</button>` : ''}
              </td>
            </tr>`).join('') || '<tr><td colspan="5" style="text-align:center;color:#999;">无配置</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`

  document.getElementById('btn-dk-add').onclick = async () => {
    const wh = document.getElementById('dk-wh').value
    const daytype = document.getElementById('dk-daytype').value
    const start = document.getElementById('dk-start').value
    const end = document.getElementById('dk-end').value
    const max = Number(document.getElementById('dk-max').value)
    const msgEl = document.getElementById('dk-msg')

    if (!start || !end || !max) return msgEl.innerHTML = ctx.msg('必填项不能为空', false)
    if (start >= end) return msgEl.innerHTML = ctx.msg('开始时间必须早于结束时间', false)

    msgEl.innerHTML = ctx.msg('保存中...', true)
    const { error } = await ctx.supabase.from('dock_capacity').insert({
      warehouse_code: wh, day_type: daytype, start_time: start, end_time: end, max_boxes: max
    })
    if (error) {
      msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false); return
    }
    msgEl.innerHTML = ctx.msg('已新增配置', true)
    renderDockCapacity(v)
  }

  v.querySelectorAll('[data-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除该配置？')) return
      const { error } = await ctx.supabase.from('dock_capacity').delete().eq('id', b.dataset.del)
      if (error) return alert(ctx.translateError(error.message))
      renderDockCapacity(v)
    }
  })

  v.querySelectorAll('[data-edit]').forEach(b => {
    b.onclick = () => {
      const modal = document.createElement('div')
      modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
      modal.innerHTML = `
        <div style="background:#fff;border-radius:12px;padding:24px;width:380px;max-width:100%;">
          <h3 style="margin-bottom:16px;">编辑产能配置</h3>
          <div class="row">
            <div><label>开始时间</label><input type="time" id="ec-start" value="${b.dataset.start}" /></div>
            <div><label>结束时间</label><input type="time" id="ec-end" value="${b.dataset.end}" /></div>
          </div>
          <div><label>最大接收量(箱)</label><input type="number" id="ec-max" min="1" value="${b.dataset.max}" /></div>
          <div id="ec-msg" style="margin-top:8px;"></div>
          <div style="text-align:right;margin-top:16px;display:flex;gap:8px;justify-content:flex-end;">
            <button class="secondary" id="ec-cancel">取消</button>
            <button id="ec-save">保存</button>
          </div>
        </div>`
      document.body.appendChild(modal)
      const close = () => modal.remove()
      modal.querySelector('#ec-cancel').onclick = close

      modal.querySelector('#ec-save').onclick = async () => {
        const start = modal.querySelector('#ec-start').value
        const end = modal.querySelector('#ec-end').value
        const max = Number(modal.querySelector('#ec-max').value)
        const msgEl = modal.querySelector('#ec-msg')
        if (!start || !end || !max) return msgEl.innerHTML = ctx.msg('必填项不能为空', false)
        if (start >= end) return msgEl.innerHTML = ctx.msg('开始时间必须早于结束时间', false)

        msgEl.innerHTML = ctx.msg('保存中...', true)
        const { error } = await ctx.supabase.from('dock_capacity')
          .update({ start_time: start, end_time: end, max_boxes: max })
          .eq('id', b.dataset.edit)
        if (error) return msgEl.innerHTML = ctx.msg(ctx.translateError(error.message), false)

        close()
        renderDockCapacity(v)
      }
    }
  })
}

// ================= 收货排队叫车（物流商合车版） =================
// 合车规则：同一物流商 + 同一司机手机号 + 同一到仓日 + 同一时段 + 同一仓库 = 一车。
// 无物流商信息的厂商自送单按 appointment_code 独立成车，保持原行为。
async function logQueueAction(action, key, code, dock) {
  try {
    await ctx.supabase.from('dock_queue_log').insert({
      appointment_code: code || null,
      vehicle_key: key || null,
      action,
      dock: dock || null,
      operator: operatorName || '未知'
    })
  } catch (e) {
    console.warn('排队日志写入失败', e)
  }
}

async function openDockManager() {
  const { data: whsRaw } = await ctx.supabase.from('warehouse')
    .select('warehouse_code, warehouse_name').order('warehouse_code')
  const whs = accessibleWhs(whsRaw)
  const whName = new Map((whsRaw || []).map(w => [w.warehouse_code, w.warehouse_name || w.warehouse_code]))
  const { data: docks } = await ctx.supabase.from('dock')
    .select('*').order('warehouse_code').order('sort_order')

  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
  box.innerHTML = `
    <div style="background:#fff;border-radius:8px;max-width:760px;width:100%;max-height:82vh;display:flex;flex-direction:column;padding:16px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <h2 style="margin:0;">码头管理</h2>
        <button class="secondary small" id="dm-close">关闭</button>
      </div>
      <div class="row" style="margin-bottom:12px;">
        <select id="dm-wh" style="flex:1;${singleWhStyle(whs)}">
          ${(whs || []).map(w => `<option value="${w.warehouse_code}">${w.warehouse_name || w.warehouse_code}</option>`).join('')}
        </select>
        <input id="dm-name" placeholder="码头名称，如 1号冷冻口" style="flex:1;" />
        <select id="dm-temp" style="flex:0 0 110px;">
          <option value="冷冻">冷冻</option>
          <option value="冷藏">冷藏</option>
          <option value="常温">常温</option>
        </select>
        <button id="dm-add" style="flex:0 0 80px;">新增</button>
      </div>
      <div style="overflow:auto;flex:1;">
        <table>
          <tr><th>仓库</th><th>码头</th><th>温层</th><th>排序</th><th>状态</th><th>操作</th></tr>
          <tbody>${(docks || []).map(d => `<tr>
            <td>${whName.get(d.warehouse_code) || d.warehouse_code}</td><td><b>${d.dock_name}</b></td><td>${d.temp_layer || '-'}</td>
            <td>${d.sort_order || 0}</td><td>${d.status === 1 ? '启用' : '停用'}</td>
            <td><button class="small danger" data-dm-del="${d.id}">删除</button></td>
          </tr>`).join('') || '<tr><td colspan="6" style="text-align:center;color:#999;">暂无码头</td></tr>'}</tbody>
        </table>
      </div>
    </div>`

  document.body.appendChild(box)
  box.querySelector('#dm-close').onclick = () => box.remove()

  box.querySelector('#dm-add').onclick = async () => {
    const wh = box.querySelector('#dm-wh').value
    const name = box.querySelector('#dm-name').value.trim()
    const temp = box.querySelector('#dm-temp').value
    if (!name) return alert('请输入码头名称')
    const { error } = await ctx.supabase.from('dock').insert({
      warehouse_code: wh, dock_name: name, temp_layer: temp, sort_order: 0, status: 1
    })
    if (error) return alert('新增失败：' + error.message)
    box.remove()
    openDockManager()
  }

  box.querySelectorAll('[data-dm-del]').forEach(b => {
    b.onclick = async () => {
      if (!confirm('确定删除该码头？')) return
      const { error } = await ctx.supabase.from('dock').delete().eq('id', b.dataset.dmDel)
      if (error) return alert('删除失败：' + error.message)
      box.remove()
      openDockManager()
    }
  })
}

function pickDock(wh) {
  return new Promise(async (resolve) => {
    let docks = []
    let busy = new Set()
    try {
      if (wh) {
        const { data } = await ctx.supabase.from('dock')
          .select('*').eq('warehouse_code', wh).eq('status', 1)
          .order('sort_order').order('dock_name')
        docks = data || []
        const { data: occupied } = await ctx.supabase.from('bill_order')
          .select('assigned_dock').eq('warehouse_code', wh).eq('queue_status', 'calling')
        busy = new Set((occupied || []).map(x => x.assigned_dock).filter(Boolean))
      }
    } catch (e) { /* 码头表未建时退回手输 */ }

    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
    box.innerHTML = `
      <div style="background:#fff;border-radius:8px;max-width:460px;width:100%;padding:20px;">
        <h2 style="margin:0 0 12px;">分配码头</h2>
        <div style="display:flex;flex-direction:column;gap:8px;max-height:50vh;overflow:auto;">
          ${docks.map(d => {
            const used = busy.has(d.dock_name)
            return `<button class="dock-pick" data-name="${d.dock_name}" ${used ? 'disabled' : ''}
              style="text-align:left;padding:10px 12px;border-radius:6px;border:1px solid ${used ? '#eee' : '#91caff'};
              background:${used ? '#f5f5f5' : '#f0f7ff'};color:${used ? '#999' : '#1677ff'};cursor:${used ? 'not-allowed' : 'pointer'};">
              <b>${d.dock_name}</b> ${d.temp_layer ? `<span style="font-size:12px;">(${d.temp_layer})</span>` : ''}
              ${used ? '<span style="font-size:12px;">占用中</span>' : ''}
            </button>`
          }).join('') || '<div style="color:#999;font-size:13px;">该仓库还没有配置码头，可在下方手动输入</div>'}
        </div>
        <div style="margin-top:12px;">
          <input id="dp-custom" placeholder="或手动输入码头名称，如 1号冷冻口" style="margin:0;" />
        </div>
        <div style="text-align:right;margin-top:12px;display:flex;gap:8px;justify-content:flex-end;">
          <button class="secondary" id="dp-cancel">取消</button>
          <button id="dp-custom-ok">确认输入</button>
        </div>
      </div>`
    document.body.appendChild(box)

    const done = (v) => { box.remove(); resolve(v) }
    box.querySelectorAll('.dock-pick').forEach(btn => {
      btn.onclick = () => done(btn.dataset.name)
    })
    box.querySelector('#dp-cancel').onclick = () => done(null)
    box.querySelector('#dp-custom-ok').onclick = () => {
      const v = box.querySelector('#dp-custom').value.trim()
      if (v) done(v)
    }
  })
}

export async function renderDockQueuePage(view, context) {
  ctx = context
  if (context.currentRole) {
    const { data: au } = await context.supabase.from('admin_users')
      .select('name').eq('id', context.currentUser.id).maybeSingle()
    operatorName = au?.name || context.currentProfile?.contact_name || '管理员'
  } else {
    operatorName = context.currentProfile?.contact_name
      || context.currentProfile?.vendor_name || '未知'
  }
  ctx.operatorName = operatorName
  await renderDockQueue(view)
}

async function renderDockQueue(v) {
  if (!isSuper() && !ctx.adminWarehouse && ctx.currentUser) {
    const { data: vw } = await ctx.supabase.from('vendor_warehouse')
      .select('warehouse_code, is_default')
      .eq('vendor_id', ctx.currentUser.id)
      .order('is_default', { ascending: false })
    ctx.adminWhs = (vw || []).map(x => x.warehouse_code)
    ctx.adminWarehouse = vw?.[0]?.warehouse_code || ''
  }
  const pageSize = 20
  let keyword = ''
  let currentDate = bjDate()
  let statusFilter = 'waiting'
  let page = 0
  let rows = []
  let total = 0
  let stats = { pending: 0, waiting: 0, calling: 0, done: 0, late: 0 }

  function bjDate() {
    const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Shanghai' }))
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }

  const byKey = (q, key, code) => key && key.indexOf('AP|') === 0
    ? q.eq('appointment_code', code)
    : q.eq('vehicle_key', key)

  async function loadData() {
    v.innerHTML = '<p style="color:#999;">加载中...</p>'
    const [statsRes, listRes] = await Promise.all([
      ctx.supabase.rpc('get_receive_stats', { p_date: currentDate, p_warehouse: ctx.adminWarehouse || null }),
      ctx.supabase.rpc('get_receive_progress', {
        p_date: currentDate,
        p_search: keyword || null,
        p_status: statusFilter === 'all' ? null : statusFilter,
        p_limit: pageSize,
        p_offset: page * pageSize,
        p_warehouse: ctx.adminWarehouse || null
      })
    ])

    if (statsRes.error) {
      v.innerHTML = ctx.msg('统计加载失败：' + statsRes.error.message, false)
      return
    }
    if (listRes.error) {
      v.innerHTML = ctx.msg('列表加载失败：' + listRes.error.message, false)
      return
    }

    const s = Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data
    stats = s || { pending: 0, waiting: 0, calling: 0, done: 0, late: 0 }
    rows = listRes.data || []
    total = rows.length ? Number(rows[0].total_count || 0) : 0
    renderPage()
  }

  function renderPage() {
    const totalPages = Math.max(1, Math.ceil(total / pageSize))
    const canRejectToday = currentDate === bjDate()

    v.innerHTML = `
      <div class="card" style="padding:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
          <h2 style="margin:0;">收货进度</h2>
          <div style="display:flex;gap:8px;">
            <button class="secondary small" id="btn-push-next">推送下一辆</button>
            <button class="secondary small" id="btn-receive">收货工作台</button>
            <button class="secondary small" id="btn-dock-board">码头看板</button>
          </div>
        </div>

        <div style="display:flex;gap:18px;font-size:13px;color:#666;margin-bottom:12px;flex-wrap:wrap;">
          <span>排队中 <b>${stats.waiting || 0}</b></span>
          <span>待签到 <b style="color:#1677ff;">${stats.pending || 0}</b></span>
          <span>待叫车 <b style="color:#d46b08;">${stats.waiting || 0}</b></span>
          <span>卸货中 <b style="color:#cf1322;">${stats.calling || 0}</b></span>
          <span>已完成 <b>${stats.done || 0}</b></span>
          <span>迟到 <b style="color:#cf1322;">${stats.late || 0}</b></span>
        </div>

        <div class="row" style="margin-bottom:12px;align-items:center;">
          <input id="dock-date" type="date" value="${currentDate}" style="flex:0 0 160px;margin:0;" />
          <select id="dock-status" style="flex:0 0 130px;margin:0;">
            <option value="waiting" ${statusFilter === 'waiting' ? 'selected' : ''}>排队中</option>
            <option value="calling" ${statusFilter === 'calling' ? 'selected' : ''}>卸货中</option>
            <option value="done" ${statusFilter === 'done' ? 'selected' : ''}>已完成</option>
            <option value="rejected" ${statusFilter === 'rejected' ? 'selected' : ''}>已拒收</option>
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>全部状态</option>
          </select>
          <input id="dock-search" placeholder="搜索预约码 / 厂商 / 物流商 / 司机 / 手机号" value="${keyword}" style="flex:1;margin:0;" />
          <button class="secondary" id="btn-dock-search" style="flex:0 0 80px;">查询</button>
        </div>

        <div class="row" style="margin-bottom:12px;align-items:center;">
          <input id="manual-checkin" placeholder="手工输入预约码，为司机签到..." style="flex:1;margin:0;" />
          <button id="btn-manual-checkin" style="flex:0 0 110px;">手动签到</button>
        </div>

        <table>
          <tr><th>签到时间</th><th>车辆 / 预约码</th><th>物流商 / 厂商</th><th>司机</th><th>本车货量</th><th>预约时段</th><th>状态 / 码头</th><th>操作</th></tr>
          <tbody>
            ${rows.map(r => {
              const codes = String(r.codes || '').split(',').filter(Boolean)
              const first = r.first_code || codes[0] || ''
              let statusHtml = ''
              if (r.status === 'calling') statusHtml = `<span style="color:#cf1322;">📢 ${r.assigned_dock || ''} 卸货中</span>`
              else if (r.status === 'waiting') statusHtml = '<span style="color:#389e0d;">🚚 排队中</span>'
              else if (r.status === 'pending') statusHtml = '<span style="color:#1677ff;">⏳ 待签到</span>'
              else if (r.status === 'rejected') statusHtml = '<span style="color:#cf1322;">❌ 已拒收</span>'
              else statusHtml = '<span style="color:#999;">✅ 已完成</span>'
              if (r.is_late) statusHtml += ' <span class="stat no">迟到</span>'

              let action = '—'
              if (r.status === 'pending') {
                action = '<span style="font-size:12px;color:#999;">待司机签到</span>'
              } else if (r.status === 'waiting') {
                action = `<button class="small" data-act="call" data-key="${r.vehicle_key}" data-code="${first}" data-wh="${r.warehouse_code || ''}">叫车</button>
                  ${canRejectToday ? `<button class="small danger" data-act="reject" data-key="${r.vehicle_key}" data-code="${first}" data-boxes="${r.boxes || 0}" style="margin-left:6px;">拒收</button>` : ''}`
              } else if (r.status === 'calling') {
                action = `<button class="small secondary" data-act="finish" data-key="${r.vehicle_key}" data-code="${first}" data-wh="${r.warehouse_code || ''}">完成收货</button>
                  ${canRejectToday ? `<button class="small danger" data-act="reject" data-key="${r.vehicle_key}" data-code="${first}" data-boxes="${r.boxes || 0}" style="margin-left:6px;">拒收</button>` : ''}`
              }

              return `<tr>
                <td>${r.check_in_time ? new Date(r.check_in_time).toLocaleTimeString() : '-'}</td>
                <td><strong>${first}</strong>${codes.length > 1 ? `<br><span style="font-size:12px;color:#1677ff;">同车 ${codes.length} 个码</span>` : ''}</td>
                <td>${r.logistics_code ? `<div style="color:#722ed1;font-size:12px;">物流商 ${r.logistics_code}</div>` : ''}${r.vendor_names || '-'}</td>
                <td>${r.driver_name || '-'}<br><span style="font-size:12px;color:#999;">${r.driver_phone || ''}</span></td>
                <td><span style="color:#cf1322;font-weight:bold;">${r.boxes || 0}</span> 箱</td>
                <td>${r.slot || '-'}</td>
                <td>${statusHtml}</td>
                <td>${action}</td>
              </tr>`
            }).join('') || '<tr><td colspan="8" style="text-align:center;color:#999;">当天暂无预约</td></tr>'}
          </tbody>
        </table>

        <div style="display:flex;justify-content:flex-end;align-items:center;gap:12px;margin-top:12px;">
          <span style="font-size:13px;color:#666;">共 ${total} 车，第 ${page + 1} / ${totalPages} 页</span>
          <button class="secondary small" id="btn-prev" ${page === 0 ? 'disabled' : ''}>上一页</button>
          <button class="secondary small" id="btn-next" ${page >= totalPages - 1 ? 'disabled' : ''}>下一页</button>
        </div>
      </div>`

    document.getElementById('dock-date').onchange = (e) => {
      currentDate = e.target.value || bjDate()
      page = 0
      loadData()
    }

    const doSearch = () => {
      keyword = document.getElementById('dock-search').value.trim()
      page = 0
      loadData()
    }
    document.getElementById('btn-dock-search').onclick = doSearch
    document.getElementById('dock-search').onkeydown = (e) => { if (e.key === 'Enter') doSearch() }

    document.getElementById('dock-status').onchange = (e) => {
      statusFilter = e.target.value
      page = 0
      loadData()
    }

    const manualCheckin = () => {
      const el = document.getElementById('manual-checkin')
      const code = (el.value || '').trim().toUpperCase()
      if (!code) return
      el.value = ''
      checkIn(code)
    }
    document.getElementById('btn-manual-checkin').onclick = manualCheckin
    document.getElementById('manual-checkin').onkeydown = (e) => {
      if (e.key === 'Enter') manualCheckin()
    }

    document.getElementById('btn-prev').onclick = () => { if (page > 0) { page--; loadData() } }
    document.getElementById('btn-next').onclick = () => { if (page + 1 < totalPages) { page++; loadData() } }

    document.getElementById('btn-receive').onclick = openReceiveQr
    document.getElementById('btn-dock-board').onclick = () => openBoardPicker()
    document.getElementById('btn-push-next').onclick = () => pushNext(ctx.adminWarehouse || null)

    v.querySelectorAll('button[data-act]').forEach(b => {
      b.onclick = () => {
        if (b.dataset.act === 'call') return callVehicle(b.dataset.key, b.dataset.code, b.dataset.wh)
        if (b.dataset.act === 'finish') return finishVehicle(b.dataset.key, b.dataset.code, b.dataset.wh)
        if (b.dataset.act === 'reject') return rejectVehicle(b.dataset.key, b.dataset.code, Number(b.dataset.boxes) || 0)
      }
    })
  }

  async function checkIn(code) {
    if (!code) return
    const { data: rws, error } = await ctx.supabase.from('bill_order')
      .select('id, appointment_code, vehicle_key, queue_status')
      .eq('appointment_code', code)

    if (error) return alert('查询失败：' + error.message)
    if (!rws || !rws.length) return alert('预约码不存在')
    if (!rws.some(r => r.queue_status === 'pending')) return alert('该预约码已签到或已过号')

    const key = rws[0].vehicle_key || ('AP|' + rws[0].appointment_code)
    const { data: updated, error: upErr } = await byKey(
      ctx.supabase.from('bill_order')
        .update({ queue_status: 'waiting', check_in_time: new Date().toISOString() })
        .eq('queue_status', 'pending'),
      key, code
    ).select('id')

    if (upErr) return alert('签到失败：' + upErr.message)
    if (!updated || !updated.length) return alert('签到失败：状态已变化，请刷新')
    await logQueueAction('checkin', key, code, null)
    alert('✅ 已签到：' + code)
    loadData()
  }

  async function sweepPending(key, code) {
    await byKey(
      ctx.supabase.from('bill_order')
        .update({ queue_status: 'waiting', check_in_time: new Date().toISOString() })
        .eq('queue_status', 'pending'),
      key, code
    )
  }

  async function callVehicle(key, code, wh) {
    const dock = await pickDock(wh)
    if (!dock) return

    await sweepPending(key, code)

    const { data: updated, error } = await byKey(
      ctx.supabase.from('bill_order')
        .update({ queue_status: 'calling', assigned_dock: dock, call_time: new Date().toISOString() })
        .eq('queue_status', 'waiting'),
      key, code
    ).select('id')

    if (error) return alert('操作失败：' + error.message)
    if (!updated || !updated.length) return alert('该车已被叫车或不在等待中，请刷新')
    await logQueueAction('call', key, code, dock)
    loadData()
  }

  async function finishVehicle(key, code, wh) {
    if (!confirm('确认该车已完成收货？')) return

    const { data: updated, error } = await byKey(
      ctx.supabase.from('bill_order')
        .update({ queue_status: 'done', done_time: new Date().toISOString() })
        .eq('queue_status', 'calling'),
      key, code
    ).select('id')

    if (error) return alert('操作失败：' + error.message)
    if (!updated || !updated.length) return alert('状态已变化，请刷新')
    await logQueueAction('done', key, code, null)
    loadData()
    pushNext(wh || null)
  }

  async function rejectVehicle(key, code, totalBoxes) {
    const modal = document.createElement('div')
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
    modal.innerHTML = `
      <div style="background:#fff;border-radius:12px;padding:22px;width:440px;max-width:100%;">
        <h3 style="margin-bottom:14px;">拒收 · ${code}</h3>
        <label>拒收原因</label>
        <select id="ar-reason">
          <option value="">请选择</option>
          <option value="温度不达标">温度不达标</option>
          <option value="包装破损/污染">包装破损/污染</option>
          <option value="临期/过期">临期/过期</option>
          <option value="品类/规格/数量不符">品类/规格/数量不符</option>
          <option value="无预约/无单据">无预约/无单据</option>
          <option value="车辆卫生/混装">车辆卫生/混装</option>
          <option value="其他">其他</option>
        </select>
        <label>拒收箱数（本车共 ${totalBoxes} 箱）</label>
        <input id="ar-boxes" type="number" min="1" max="${totalBoxes}" value="${totalBoxes}" />
        <label id="ar-temp-label" style="display:none;">实测温度（℃）</label>
        <input id="ar-temp" type="number" step="0.1" style="display:none;" />
        <label>备注</label>
        <input id="ar-note" placeholder="其他原因必填" />
        <div id="ar-msg" style="color:#cf1322;font-size:13px;margin-top:6px;"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
          <button class="secondary" id="ar-cancel">取消</button>
          <button class="danger" id="ar-ok">确认拒收</button>
        </div>
      </div>`
    document.body.appendChild(modal)
    const close = () => modal.remove()
    modal.querySelector('#ar-cancel').onclick = close
    const reasonEl = modal.querySelector('#ar-reason')
    const tempEl = modal.querySelector('#ar-temp')
    const tempLabel = modal.querySelector('#ar-temp-label')
    reasonEl.onchange = () => {
      const show = reasonEl.value === '温度不达标'
      tempEl.style.display = show ? 'block' : 'none'
      tempLabel.style.display = show ? 'block' : 'none'
    }
    modal.querySelector('#ar-ok').onclick = async () => {
      const m = modal.querySelector('#ar-msg')
      const boxes = Number(modal.querySelector('#ar-boxes').value)
      const reason = reasonEl.value
      const note = modal.querySelector('#ar-note').value.trim()
      const temperature = tempEl.value === '' ? null : Number(tempEl.value)
      if (!reason) { m.innerText = '请选择拒收原因'; return }
      if (!boxes || boxes <= 0 || boxes > totalBoxes) { m.innerText = '拒收箱数不正确'; return }
      if (reason === '温度不达标' && temperature === null) { m.innerText = '请填写实测温度'; return }
      if (reason === '其他' && !note) { m.innerText = '请填写备注'; return }
      const btn = modal.querySelector('#ar-ok')
      btn.disabled = true
      btn.innerText = '提交中...'
      const { data, error } = await ctx.supabase.rpc('admin_reject', {
        p_code: code,
        p_boxes: boxes,
        p_reason: reason,
        p_note: note || null,
        p_temperature: temperature
      })
      if (error) {
        m.innerText = '拒收失败：' + error.message
        btn.disabled = false
        btn.innerText = '确认拒收'
        return
      }
      const r = Array.isArray(data) ? data[0] : data
      if (!r || !r.ok) {
        m.innerText = (r && r.message) || '拒收失败'
        btn.disabled = false
        btn.innerText = '确认拒收'
        return
      }
      close()
      alert(r.message || '已拒收')
      loadData()
    }
  }

  async function pushNext(wh) {
    const { data, error } = await ctx.supabase.rpc('next_waiting_vehicle', { p_warehouse: wh || null })
    if (error) return alert('系统推送失败：' + error.message)
    const r = (data || [])[0]
    if (!r) return

    if (!confirm(`系统推送下一辆：${r.appointment_code}\n${r.vendor_names || ''} · ${r.boxes || 0} 箱\n请选择码头`)) return
    const dock = await pickDock(r.warehouse_code)
    if (!dock) return

    await sweepPending(r.vehicle_key, r.appointment_code)

    const { data: updated, error: upErr } = await byKey(
      ctx.supabase.from('bill_order')
        .update({ queue_status: 'calling', assigned_dock: dock, call_time: new Date().toISOString() })
        .eq('queue_status', 'waiting'),
      r.vehicle_key, r.appointment_code
    ).select('id')

    if (upErr) return alert('推送叫车失败：' + upErr.message)
    if (!updated || !updated.length) return alert('该车已被叫车或不在等待中，请刷新')
    await logQueueAction('call', r.vehicle_key, r.appointment_code, dock)
    loadData()
  }

  function openReceiveQr() {
    const url = 'https://bill.mahui.pw/receive.html'
    const box = document.createElement('div')
    box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px;'
    box.innerHTML = `
      <div style="background:#fff;border-radius:8px;max-width:360px;width:100%;padding:20px;text-align:center;">
        <h2 style="margin:0 0 8px;">收货工作台</h2>
        <p style="font-size:13px;color:#666;margin-bottom:12px;">手机扫码打开，收货员输入姓名和手机号登录后即可叫车、完成收货。</p>
        <div id="rcv-qr" style="display:flex;justify-content:center;margin-bottom:12px;"></div>
        <input readonly value="${url}" style="font-size:12px;" onclick="this.select()" />
        <button class="secondary" id="rcv-close" style="width:100%;">关闭</button>
      </div>`
    document.body.appendChild(box)
    box.querySelector('#rcv-close').onclick = () => box.remove()
    box.onclick = (e) => { if (e.target === box) box.remove() }
    const qrEl = box.querySelector('#rcv-qr')
    if (window.QRCode) {
      new window.QRCode(qrEl, { text: url, width: 220, height: 220, correctLevel: window.QRCode.CorrectLevel.M })
    } else {
      qrEl.innerHTML = `<img src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}" />`
    }
  }

  loadData()
}