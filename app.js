/* app.js —— 界面渲染与动画播放控制 */

(function () {
  'use strict';

  var E = window.RecursionEngine;
  var BASE_INTERVAL = 950; // 1× 速度下每步间隔(ms)

  var state = {
    algoKey: 'maxDepth',
    trace: null,
    stepIndex: 0,
    playing: false,
    timer: null,
    speed: 1,
    prevVisible: new Set(),
    codeOverride: null
  };

  var $ = function (id) { return document.getElementById(id); };
  var treeView = $('treeView');
  var callView = $('callView');

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------------- 初始化 ---------------- */

  function init() {
    initCollapse();
    initResizers();
    renderAlgoList();
    bindEvents();
    initAI();
    load();
  }

  // 左栏三块内容做成手风琴：点标题展开一块、同时收起其它块
  function initCollapse() {
    var cards = Array.prototype.slice.call(document.querySelectorAll('.collapse-card'));
    cards.forEach(function (card) {
      card.querySelector('.section-head').addEventListener('click', function () {
        var willOpen = !card.classList.contains('open');
        cards.forEach(function (c) { c.classList.remove('open'); });
        if (willOpen) card.classList.add('open');
      });
    });
  }

  /* ---------------- 可拖拽布局 ---------------- */

  var LAYOUT_KEY = 'algo-lab-layout-v1';
  var LAYOUT_DEFAULT = { left: 250, right: 270, treeH: 380 };
  var layout = loadLayout();

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function loadLayout() {
    try {
      var raw = window.localStorage && localStorage.getItem(LAYOUT_KEY);
      if (!raw) return Object.assign({}, LAYOUT_DEFAULT);
      var o = JSON.parse(raw);
      return {
        left: clamp(Number(o.left) || LAYOUT_DEFAULT.left, 180, 480),
        right: clamp(Number(o.right) || LAYOUT_DEFAULT.right, 200, 480),
        treeH: clamp(Number(o.treeH) || LAYOUT_DEFAULT.treeH, 160, 900)
      };
    } catch (e) { return Object.assign({}, LAYOUT_DEFAULT); }
  }

  function saveLayout() {
    try { if (window.localStorage) localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (e) {}
  }

  function applyLayout() {
    var ws = document.querySelector('.workspace');
    if (!ws || !ws.style) return;
    ws.style.setProperty('--left-w', layout.left + 'px');
    ws.style.setProperty('--right-w', layout.right + 'px');
    ws.style.setProperty('--tree-h', layout.treeH + 'px');
  }

  function initResizers() {
    applyLayout();
    var ws = document.querySelector('.workspace');
    var center = document.querySelector('.center-col');

    function workspaceWidth() {
      var w = ws && ws.getBoundingClientRect ? ws.getBoundingClientRect().width : 0;
      return w > 600 ? w : 1400;
    }
    function centerHeight() {
      var h = center && center.getBoundingClientRect ? center.getBoundingClientRect().height : 0;
      return h > 300 ? h : 900;
    }

    function bind(el, axis, sign, getter, setter, resetVal) {
      if (!el || !el.addEventListener) return;
      var startPos = 0, startVal = 0, dragging = false;

      el.addEventListener('pointerdown', function (e) {
        dragging = true;
        startPos = axis === 'x' ? e.clientX : e.clientY;
        startVal = getter();
        if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (er) {} }
        document.body.classList.add(axis === 'x' ? 'resizing-x' : 'resizing-y');
        e.preventDefault();
      });
      el.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var pos = axis === 'x' ? e.clientX : e.clientY;
        setter(startVal + sign * (pos - startPos));
        applyLayout();
      });
      function end() {
        if (!dragging) return;
        dragging = false;
        document.body.classList.remove('resizing-x', 'resizing-y');
        saveLayout();
      }
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('dblclick', function () {
        setter(resetVal); applyLayout(); saveLayout();
      });
    }

    bind($('leftResizer'), 'x', 1,
      function () { return layout.left; },
      function (v) { layout.left = clamp(Math.round(v), 180, Math.max(180, Math.min(480, workspaceWidth() - layout.right - 320))); },
      LAYOUT_DEFAULT.left);

    bind($('rightResizer'), 'x', -1,
      function () { return layout.right; },
      function (v) { layout.right = clamp(Math.round(v), 200, Math.max(200, Math.min(480, workspaceWidth() - layout.left - 320))); },
      LAYOUT_DEFAULT.right);

    bind($('rowResizer'), 'y', 1,
      function () { return layout.treeH; },
      function (v) { layout.treeH = clamp(Math.round(v), 160, Math.max(160, Math.min(900, centerHeight() - 200))); },
      LAYOUT_DEFAULT.treeH);
  }

  function renderAlgoList() {
    var groups = {};
    Object.keys(E.ALGORITHMS).forEach(function (key) {
      var a = E.ALGORITHMS[key];
      (groups[a.category] = groups[a.category] || []).push(a);
    });
    var html = '';
    Object.keys(groups).forEach(function (cat) {
      html += '<div class="algo-group">' + esc(cat) + '</div>';
      groups[cat].forEach(function (a) {
        html += '<button class="algo-btn' + (a.key === state.algoKey ? ' active' : '') +
          '" data-key="' + a.key + '">' + esc(a.name) + '</button>';
      });
    });
    $('algoList').innerHTML = html;
    Array.prototype.forEach.call($('algoList').querySelectorAll('.algo-btn'), function (btn) {
      btn.addEventListener('click', function () {
        state.algoKey = btn.dataset.key;
        state.codeOverride = null;
        renderAlgoList();
        applyInputs();
        load();
      });
    });
    applyInputs();
  }

  // 根据算法声明的 inputs 显示对应输入区
  function applyInputs() {
    var inputs = E.ALGORITHMS[state.algoKey].inputs;
    function show(id, on) { $(id).classList.toggle('hidden', !on); }
    show('rowTree', inputs.indexOf('tree') >= 0);
    show('rowN', inputs.indexOf('n') >= 0);
    show('rowArray', inputs.indexOf('array') >= 0);
    show('rowCustom', inputs.indexOf('custom') >= 0);
    show('targetRow', inputs.indexOf('target') >= 0);
    show('presetRow', inputs.indexOf('tree') >= 0);
    var titles = { tree: '输入二叉树', number: '输入参数 n', array: '输入数组', custom: '自定义函数' };
    $('inputTitle').textContent = titles[E.ALGORITHMS[state.algoKey].domain] || '输入参数';
    $('codeLang').textContent = E.ALGORITHMS[state.algoKey].codeLang || 'C';
  }

  function bindEvents() {
    $('treeExpandBtn').addEventListener('click', function () {
      var on = document.body.classList.toggle('focus-tree');
      this.textContent = on ? '⤡ 还原' : '⤢ 放大';
    });
    $('buildBtn').addEventListener('click', load);
    ['treeInput', 'nInput', 'arrInput', 'targetInput', 'customArgsInput'].forEach(function (id) {
      $(id).addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); load(); }
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.preset'), function (btn) {
      btn.addEventListener('click', function () {
        $('treeInput').value = btn.dataset.tree;
        load();
      });
    });

    $('playBtn').addEventListener('click', togglePlay);
    $('prevBtn').addEventListener('click', function () { pause(); setStep(state.stepIndex - 1); });
    $('nextBtn').addEventListener('click', function () { pause(); setStep(state.stepIndex + 1); });
    $('resetBtn').addEventListener('click', function () { pause(); setStep(0); });
    $('replayBtn').addEventListener('click', function () { pause(); setStep(0); play(); });
    $('progress').addEventListener('input', function (e) {
      pause(); setStep(parseInt(e.target.value, 10));
    });
    $('speed').addEventListener('change', function (e) {
      state.speed = parseFloat(e.target.value);
      if (state.playing) { clearInterval(state.timer); startTimer(); }
    });

    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); setStep(state.stepIndex - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); pause(); setStep(state.stepIndex + 1); }
    });
  }

  /* ---------------- 描述生成（本地规则 / 可选外部模型） ---------------- */

  function loadCfg() {
    try { return JSON.parse(localStorage.getItem('algo-lab-ai') || '{}'); }
    catch (e) { return {}; }
  }

  function saveCfg(cfg) {
    try { localStorage.setItem('algo-lab-ai', JSON.stringify(cfg)); } catch (e) {}
  }

  function setAiStatus(msg, cls) {
    $('aiStatus').textContent = msg;
    $('aiStatus').className = 'ai-status ' + (cls || '');
  }

  function initAI() {
    var cfg = loadCfg();
    $('aiEndpoint').value = cfg.endpoint || '';
    $('aiKey').value = cfg.key || '';
    $('aiModel').value = cfg.model || '';
    $('aiModeBadge').textContent = (cfg.endpoint && cfg.key) ? '模型' : '本地';
    $('aiSaveCfg').addEventListener('click', function () {
      saveCfg({
        endpoint: $('aiEndpoint').value.trim(),
        key: $('aiKey').value.trim(),
        model: $('aiModel').value.trim()
      });
      $('aiModeBadge').textContent = ($('aiEndpoint').value.trim() && $('aiKey').value.trim()) ? '模型' : '本地';
      setAiStatus('配置已保存到本机浏览器', 'ok');
    });
    $('aiGenerateBtn').addEventListener('click', generateFromPrompt);
  }

  async function generateFromPrompt() {
    var prompt = $('aiPrompt').value.trim();
    if (!prompt) { setAiStatus('请先输入算法描述', 'err'); return; }
    var cfg = loadCfg();
    var useModel = !!(cfg.endpoint && cfg.key);
    $('aiGenerateBtn').disabled = true;
    setAiStatus(useModel ? '正在请求模型…' : '正在本地匹配…', 'loading');
    try {
      var result;
      if (useModel) {
        try {
          result = await window.AIEngine.remoteGenerate(prompt, cfg);
        } catch (err) {
          setAiStatus('模型调用失败：' + err.message + '，已改用本地规则', 'err');
          result = window.AIEngine.localGenerate(prompt);
        }
      } else {
        result = window.AIEngine.localGenerate(prompt);
      }
      if (!result) {
        setAiStatus('没有识别到已知算法，试试更明确的说法，例如「二叉树最大深度」「斐波那契」', 'err');
        return;
      }
      state.algoKey = result.algoKey;
      state.codeOverride = result.code;
      renderAlgoList();
      applyInputs();
      load();
      $('codeLang').textContent = 'C · 生成';
      setAiStatus(result.reason + '（来源：' + (result.source === 'model' ? '模型' : '本地') + '）', 'ok');
    } catch (e) {
      setAiStatus('生成失败：' + e.message, 'err');
    } finally {
      $('aiGenerateBtn').disabled = false;
    }
  }

  /* ---------------- 载入 / 播放 ---------------- */

  function load() {
    pause();
    try {
      state.trace = E.generateTrace({
        algoKey: state.algoKey,
        treeText: $('treeInput').value,
        nText: $('nInput').value,
        arrText: $('arrInput').value,
        target: $('targetInput').value,
        customCode: $('customCodeInput').value,
        customArgs: $('customArgsInput').value
      });
    } catch (err) {
      $('explainText').textContent = '生成失败：' + err.message;
      return;
    }
    var vt = state.trace.viewType;
    $('modelTitle').textContent = vt === 'tree' ? '二叉树' : (vt === 'array' ? '数组视图' : '参数视图');
    $('modelLegend').classList.toggle('hidden', vt !== 'tree');
    state.stepIndex = 0;
    state.prevVisible = new Set();
    renderAll();
  }

  function setStep(i) {
    if (!state.trace) return;
    var last = state.trace.steps.length - 1;
    state.stepIndex = Math.max(0, Math.min(last, i));
    renderAll();
  }

  function startTimer() {
    state.timer = setInterval(function () {
      if (state.stepIndex >= state.trace.steps.length - 1) { pause(); return; }
      setStep(state.stepIndex + 1);
    }, BASE_INTERVAL / state.speed);
  }

  function play() {
    if (!state.trace || state.playing) return;
    if (state.stepIndex >= state.trace.steps.length - 1) setStep(0);
    state.playing = true;
    $('playBtn').textContent = '⏸';
    startTimer();
  }

  function pause() {
    state.playing = false;
    if (state.timer) clearInterval(state.timer);
    state.timer = null;
    $('playBtn').textContent = '▶';
  }

  function togglePlay() { state.playing ? pause() : play(); }

  /* ---------------- 汇总当前步骤的可见状态 ---------------- */

  function computeView() {
    var t = state.trace;
    var called = new Set(), returned = new Set(), lastKind = {};
    var currentId = null;
    for (var i = 0; i <= state.stepIndex; i++) {
      var s = t.steps[i];
      called.add(s.callId);
      lastKind[s.callId] = s.kind;
      if (s.kind === 'return') returned.add(s.callId);
      currentId = s.callId;
    }
    return {
      called: called, returned: returned, lastKind: lastKind,
      currentId: currentId, step: t.steps[state.stepIndex]
    };
  }

  /* ---------------- 渲染：数据视图（树 / 数组 / 通用） ---------------- */

  function renderModel(view) {
    var vt = state.trace.viewType;
    if (vt === 'tree') renderTreeView(view);
    else if (vt === 'array') renderArrayView(view);
    else renderGenericView(view);
  }

  function renderTreeView(view) {
    var t = state.trace;
    var nodes = t.model || [];
    if (!nodes.length) {
      treeView.innerHTML = '<div class="hint" style="padding:20px">二叉树为空，请输入节点。</div>';
      return;
    }
    var callByNode = {};
    t.callTree.forEach(function (c) { if (c.nodeId) callByNode[c.nodeId] = c; });

    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    nodes.forEach(function (n) {
      minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
      minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
    });
    var pad = 52;
    var vbX = minX - pad, vbY = minY - pad;
    var vbW = (maxX - minX) + pad * 2, vbH = (maxY - minY) + pad * 2;

    var svg = '<svg viewBox="' + vbX + ' ' + vbY + ' ' + vbW + ' ' + vbH +
      '" preserveAspectRatio="xMidYMid meet">';

    nodes.forEach(function (n) {
      if (n.left) svg += '<line class="edge" x1="' + n.x + '" y1="' + n.y + '" x2="' + n.left.x + '" y2="' + n.left.y + '"/>';
      if (n.right) svg += '<line class="edge" x1="' + n.x + '" y1="' + n.y + '" x2="' + n.right.x + '" y2="' + n.right.y + '"/>';
    });

    nodes.forEach(function (n) {
      var cls = 'tnode plain';
      var c = callByNode[n.id];
      if (c && view.returned.has(c.id)) cls = 'tnode done';
      if (c && view.called.has(c.id) && !view.returned.has(c.id)) cls = 'tnode instack';
      if (view.step && view.step.nodeId === n.id) cls = 'tnode current';
      svg += '<g class="' + cls + '">' +
        '<circle cx="' + n.x + '" cy="' + n.y + '" r="21"/>' +
        '<text x="' + n.x + '" y="' + (n.y + 5) + '">' + esc(n.val) + '</text>' +
        '</g>';
    });
    svg += '</svg>';
    treeView.innerHTML = svg;
  }

  function renderArrayView(view) {
    var t = state.trace;
    var extra = (view.step && view.step.extra) || {};
    var arr = extra.array || t.model || [];
    var l = extra.l, r = extra.r, mid = extra.mid;
    var comparing = extra.comparing || [];
    var html = '<div class="array-wrap"><div class="array-cells">';
    arr.forEach(function (v, i) {
      var cls = 'array-cell';
      if (l !== undefined && l !== null && r !== undefined && i >= l && i <= r) cls += ' in-range';
      if (comparing.indexOf(i) >= 0) cls += ' comparing';
      if (i === mid) cls += ' mid';
      html += '<div class="' + cls + '"><span class="idx">' + i + '</span>' + esc(v) + '</div>';
    });
    html += '</div><div class="array-note">';
    if (l !== undefined && l !== null) {
      html += '当前查找区间 [ ' + l + ' , ' + r + ' ]' + (mid !== undefined && mid !== null ? '　·　中点 mid = ' + mid : '');
    } else {
      html += '黄色为正在比较的元素　·　步骤推进时数组会实时更新';
    }
    html += '</div></div>';
    treeView.innerHTML = html;
  }

  function renderGenericView(view) {
    var s = view.step || {};
    var extra = s.extra || {};
    var argText = extra.args ? extra.args.join(', ')
      : (extra.n !== undefined && extra.n !== null ? String(extra.n) : null);
    var chain = (s.stack || []).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('');
    treeView.innerHTML = '<div class="generic-wrap">' +
      '<div class="generic-n">' + (argText !== null ? esc(argText) : 'ƒ') + '</div>' +
      '<div class="generic-label">当前调用链（栈顶在右）</div>' +
      '<div class="generic-chain">' + (chain || '<span>空</span>') + '</div>' +
      '</div>';
  }

  /* ---------------- 渲染：递归调用树 ---------------- */

  function renderCallTree(view) {
    var t = state.trace;
    var visible = t.callTree.filter(function (c) { return view.called.has(c.id); });
    if (!visible.length) {
      callView.innerHTML = '<div class="hint" style="padding:20px">尚无调用。</div>';
      state.prevVisible = new Set();
      return;
    }

    var byId = {};
    t.callTree.forEach(function (c) { byId[c.id] = c; });

    var BW = 148, BH = 46;
    var minX = Infinity, maxX = -Infinity, maxY = 0;
    visible.forEach(function (c) {
      minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x); maxY = Math.max(maxY, c.y);
    });
    var offsetX = 90 - minX, offsetY = 66;
    var W = (maxX - minX) + 180, H = maxY + offsetY + 70;

    var svg = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">';
    svg += '<g transform="translate(' + offsetX + ',' + offsetY + ')">';

    // 连线
    visible.forEach(function (c) {
      if (!c.parentId || !view.called.has(c.parentId)) return;
      var p = byId[c.parentId];
      if (!p) return;
      var bright = (view.currentId === c.id || view.currentId === p.id);
      svg += '<line class="edge' + (bright ? ' bright' : '') + '" x1="' + p.x + '" y1="' + (p.y + BH / 2) +
        '" x2="' + c.x + '" y2="' + (c.y - BH / 2) + '"/>';
    });

    // 节点
    visible.forEach(function (c) {
      var kind = view.returned.has(c.id) ? 'return' :
        (view.lastKind[c.id] === 'note' ? 'note' : 'call');
      var pending = !view.returned.has(c.id) ? ' pending' : '';
      var cur = view.currentId === c.id ? ' current' : '';
      var fresh = state.prevVisible.has(c.id) ? '' : ' newborn';
      var retText = view.returned.has(c.id)
        ? '↳ 返回 ' + fmt(c.value)
        : (kind === 'note' ? '↳ 执行中…' : '↳ 等待结果…');

      svg += '<g class="callnode ' + kind + pending + cur + fresh + '">' +
        '<title>' + esc(c.detail || '') + '</title>' +
        '<rect x="' + (c.x - BW / 2) + '" y="' + (c.y - BH / 2) + '" width="' + BW + '" height="' + BH + '"/>' +
        '<text class="depth" x="' + c.x + '" y="' + (c.y - BH / 2 - 8) + '">第 ' + (c.depth + 1) + ' 层</text>' +
        '<text class="fname" x="' + c.x + '" y="' + (c.y - 1) + '">' + esc(c.label) + '</text>' +
        '<text class="ret" x="' + c.x + '" y="' + (c.y + 15) + '">' + esc(retText) + '</text>' +
        '</g>';
    });

    svg += '</g></svg>';
    callView.innerHTML = svg;

    state.prevVisible = new Set(visible.map(function (c) { return c.id; }));
    scrollToCurrent();
  }

  function fmt(v) {
    if (v === true) return 'true';
    if (v === false) return 'false';
    if (v === null) return 'null';
    if (v === undefined) return '—';
    return String(v);
  }

  function scrollToCurrent() {
    var cur = callView.querySelector('.callnode.current');
    if (!cur) return;
    var b = cur.getBoundingClientRect(), c = callView.getBoundingClientRect();
    if (b.left < c.left + 30 || b.right > c.right - 30) {
      callView.scrollLeft += (b.left + b.width / 2) - (c.left + c.width / 2);
    }
    if (b.top < c.top + 24 || b.bottom > c.bottom - 24) {
      callView.scrollTop += (b.top + b.height / 2) - (c.top + c.height / 2);
    }
  }

  /* ---------------- 渲染：代码 / 状态 / 控制 ---------------- */

  function renderCode(view) {
    var lines = state.codeOverride || state.trace.code;
    var active = view.step ? view.step.codeLine : -1;
    var html = '';
    lines.forEach(function (line, i) {
      html += '<div class="code-line' + (i === active ? ' active' : '') + '">' +
        '<span class="ln">' + (i + 1) + '</span><span>' + esc(line) + '</span></div>';
    });
    $('codeBlock').innerHTML = html;
    var el = $('codeBlock').querySelector('.active');
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  function renderStatus(view) {
    var s = view.step;
    var total = state.trace.steps.length;
    $('stepBadge').textContent = '第 ' + (state.stepIndex + 1) + ' / ' + total + ' 步';
    $('explainText').textContent = s.detail;

    var kindText = { call: '进入函数调用', note: '执行说明', return: '返回结果' };
    $('kindBadge').className = 'kind-badge kind-' + (s.kind || 'idle');
    $('kindBadge').textContent = kindText[s.kind] || '—';

    if (s.stack && s.stack.length) {
      $('stackView').innerHTML = s.stack.map(function (label, i) {
        var top = i === s.stack.length - 1;
        return '<div class="stack-item' + (top ? ' top' : '') + '">' +
          '<span>' + (top ? '▸ ' : '　') + esc(label) + '</span><span>' + (i + 1) + '</span></div>';
      }).join('');
    } else {
      $('stackView').innerHTML = '<div class="stack-empty">（空栈）</div>';
    }

    var vars = s.kind === 'call' ? s.args : (s.vars || {});
    var keys = Object.keys(vars || {});
    $('varsView').innerHTML = keys.length
      ? keys.map(function (k) {
          return '<div class="kv"><b>' + esc(k) + '</b>' + esc(fmt(vars[k])) + '</div>';
        }).join('')
      : '<span class="stack-empty">—</span>';

    $('outputView').textContent = s.output && s.output.length ? '[ ' + s.output.join(', ') + ' ]' : '—';

    $('progress').max = total - 1;
    $('progress').value = state.stepIndex;
    $('progressText').textContent = (state.stepIndex + 1) + ' / ' + total;
    $('prevBtn').disabled = state.stepIndex === 0;
    $('nextBtn').disabled = state.stepIndex === total - 1;
  }

  function renderAll() {
    if (!state.trace) return;
    var view = computeView();
    renderModel(view);
    renderCallTree(view);
    renderCode(view);
    renderStatus(view);
  }

  init();
})();
