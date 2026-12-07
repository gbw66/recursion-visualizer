/*
 * engine.js —— 通用算法可视化核心引擎
 *
 * 定位：不限于二叉树递归。任何算法（递归/非递归、树/数组/数值/自定义函数）
 * 只要能被描述成一份 trace，就能复用整套动画、暂停、回放能力。
 *
 * trace 结构（与界面完全解耦）：
 *   {
 *     steps:    [ { kind, callId, parentId, label, depth, codeLine,
 *                   detail, vars, stack, output, value, extra } ... ],
 *     callTree: [ { id, parentId, label, depth, value, codeLine } ... ],
 *     model:    当前被可视化的数据（树节点 / 数组 / 数值…）,
 *     viewType: 'tree' | 'array' | 'generic'
 *   }
 *   kind：'call'（进入调用）/ 'note'（执行说明）/ 'return'（返回）
 *
 * 新增算法只需往 ALGORITHMS 注册一个对象：{ key,name,category,domain,view,code,inputs,run }
 */

(function (global) {
  'use strict';

  /* ---------------- 通用工具 ---------------- */

  function fmt(v) {
    if (v === true) return 'true';
    if (v === false) return 'false';
    if (v === null) return 'NULL';
    if (v === undefined) return '—';
    return String(v);
  }

  function parseArray(text) {
    return String(text || '')
      .split(/[,，\s]+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return s.length > 0; })
      .map(function (s) {
        if (s === 'null' || s === 'NULL' || s === 'None' || s === '#') return null;
        if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
        return s;
      });
  }

  function parseNumberArray(text) {
    return parseArray(text).filter(function (v) { return typeof v === 'number'; });
  }

  /* ---------------- 二叉树 ---------------- */

  function buildTree(arr) {
    if (!arr.length || arr[0] === null) return null;
    var nodes = arr.map(function (v, i) {
      return v === null ? null : { id: 'n' + i, pos: i, val: v, left: null, right: null };
    });
    var queue = [nodes[0]];
    var i = 1;
    while (queue.length && i < arr.length) {
      var cur = queue.shift();
      if (i < arr.length) {
        if (arr[i] !== null) { cur.left = nodes[i]; queue.push(nodes[i]); }
        i++;
      }
      if (i < arr.length) {
        if (arr[i] !== null) { cur.right = nodes[i]; queue.push(nodes[i]); }
        i++;
      }
    }
    return nodes[0];
  }

  function listTree(root) {
    var out = [];
    (function walk(n) {
      if (!n) return;
      walk(n.left); out.push(n); walk(n.right);
    })(root);
    return out;
  }

  function layoutTree(root) {
    var x = 0, GAP_X = 98, GAP_Y = 104;
    (function walk(n, depth) {
      if (!n) return;
      walk(n.left, depth + 1);
      n.x = x * GAP_X; n.y = depth * GAP_Y; n.depth = depth; x++;
      walk(n.right, depth + 1);
    })(root, 0);
    return listTree(root);
  }

  function argLabel(node, tag) {
    if (node) return String(node.val);
    return 'NULL' + (tag ? '·' + tag : '');
  }

  /* ---------------- Trace 构建器 ---------------- */

  function createTracer() {
    var steps = [], callTree = [], counter = 0, output = [];

    function find(id) {
      for (var i = 0; i < callTree.length; i++) if (callTree[i].id === id) return callTree[i];
      return null;
    }

    function stackOf(callId, excludeSelf) {
      var stack = [], cur = find(callId);
      while (cur) {
        if (!(excludeSelf && cur.id === callId)) stack.unshift(cur.label);
        cur = cur.parentId ? find(cur.parentId) : null;
      }
      return stack;
    }

    function call(parentId, label, args, depth, codeLine, detail, extra) {
      var id = 'c' + counter++;
      callTree.push({
        id: id, parentId: parentId, label: label, args: args || {},
        nodeId: (extra && extra.nodeId) || null,
        depth: depth, value: undefined, codeLine: codeLine, detail: detail
      });
      steps.push({
        kind: 'call', callId: id, parentId: parentId, label: label,
        nodeId: (extra && extra.nodeId) || null,
        args: Object.assign({}, args || {}), depth: depth, codeLine: codeLine,
        detail: detail, stack: stackOf(id), output: output.slice(), extra: extra || {}
      });
      return id;
    }

    function note(callId, codeLine, detail, vars, extra) {
      var c = find(callId);
      steps.push({
        kind: 'note', callId: callId, codeLine: codeLine, detail: detail,
        vars: Object.assign({}, vars || {}), depth: c ? c.depth : 0,
        stack: stackOf(callId), output: output.slice(), extra: extra || {}
      });
    }

    function ret(callId, value, codeLine, detail, extra) {
      var c = find(callId);
      if (c) c.value = value;
      steps.push({
        kind: 'return', callId: callId, value: value, codeLine: codeLine,
        detail: detail, depth: c ? c.depth : 0,
        stack: stackOf(callId, true), output: output.slice(), extra: extra || {}
      });
    }

    function visit(callId, value, codeLine, detail, vars, extra) {
      output.push(value);
      note(callId, codeLine, detail + '，输出 → [' + output.join(', ') + ']', vars, extra);
    }

    return {
      steps: steps, callTree: callTree, call: call, note: note, ret: ret, visit: visit,
      getOutput: function () { return output.slice(); }
    };
  }

  function layoutCallTree(callTree) {
    var children = {};
    callTree.forEach(function (c) { children[c.id] = []; });
    callTree.forEach(function (c) {
      if (c.parentId && children[c.parentId]) children[c.parentId].push(c.id);
    });
    var GAP_X = 176, GAP_Y = 92, leaf = 0, pos = {};
    function place(id) {
      var kids = children[id];
      if (!kids.length) pos[id] = leaf++;
      else {
        kids.forEach(place);
        pos[id] = (pos[kids[0]] + pos[kids[kids.length - 1]]) / 2;
      }
    }
    callTree.forEach(function (c) {
      if (!c.parentId || !children[c.parentId]) place(c.id);
    });
    callTree.forEach(function (c) {
      c.x = pos[c.id] * GAP_X;
      c.y = c.depth * GAP_Y;
    });
  }

  /* ---------------- 算法注册表 ---------------- */

  var ALGORITHMS = {};

  /* ===== 二叉树类 ===== */

  function makeTraversal(key, fnName, cnName, order, code, lineMap) {
    return {
      key: key, name: cnName, category: '二叉树', domain: 'tree', view: 'tree',
      inputs: ['tree'], codeLang: 'C',
      desc: '递归遍历：根/左/右的处理顺序决定遍历结果。',
      code: code,
      run: function (ctx) {
        function rec(node, depth, parentId, tag) {
          var label = fnName + '(' + argLabel(node, tag) + ')';
          var id = ctx.call(parentId, label, { 节点: node ? node.val : 'NULL' }, depth, lineMap.call, '进入 ' + label,
            { nodeId: node ? node.id : null });
          if (!node) {
            ctx.note(id, lineMap.base, '空节点，满足终止条件，直接返回');
            ctx.ret(id, null, lineMap.base, '返回上一层');
            return;
          }
          if (order === 'pre') ctx.visit(id, node.val, lineMap.visit, '访问根节点 ' + node.val);
          ctx.note(id, lineMap.left, '递归进入左子树');
          rec(node.left, depth + 1, id, '左');
          if (order === 'in') ctx.visit(id, node.val, lineMap.visit, '访问根节点 ' + node.val);
          ctx.note(id, lineMap.right, '递归进入右子树');
          rec(node.right, depth + 1, id, '右');
          if (order === 'post') ctx.visit(id, node.val, lineMap.visit, '访问根节点 ' + node.val);
          ctx.ret(id, null, lineMap.ret, '本层调用结束，返回上一层');
        }
        rec(ctx.root, 0, null, '');
      }
    };
  }

  ALGORITHMS.preorder = makeTraversal('preorder', 'preorder', '前序遍历（根→左→右）', 'pre',
    [
      'void preorder(Node *node) {',
      '  if (node == NULL) return;',
      '  visit(node->val);        /* 先访问根 */',
      '  preorder(node->left);    /* 再递归左 */',
      '  preorder(node->right);   /* 最后递归右 */',
      '}'
    ], { call: 0, base: 1, visit: 2, left: 3, right: 4, ret: 5 });

  ALGORITHMS.inorder = makeTraversal('inorder', 'inorder', '中序遍历（左→根→右）', 'in',
    [
      'void inorder(Node *node) {',
      '  if (node == NULL) return;',
      '  inorder(node->left);     /* 先递归左 */',
      '  visit(node->val);        /* 再访问根 */',
      '  inorder(node->right);    /* 最后递归右 */',
      '}'
    ], { call: 0, base: 1, left: 2, visit: 3, right: 4, ret: 5 });

  ALGORITHMS.postorder = makeTraversal('postorder', 'postorder', '后序遍历（左→右→根）', 'post',
    [
      'void postorder(Node *node) {',
      '  if (node == NULL) return;',
      '  postorder(node->left);   /* 先递归左 */',
      '  postorder(node->right);  /* 再递归右 */',
      '  visit(node->val);        /* 最后访问根 */',
      '}'
    ], { call: 0, base: 1, left: 2, right: 3, visit: 4, ret: 5 });

  ALGORITHMS.maxDepth = {
    key: 'maxDepth', name: '二叉树的最大深度', category: '二叉树', domain: 'tree', view: 'tree',
    inputs: ['tree'], codeLang: 'C',
    desc: '分治递归：左右子树深度取较大值 +1。观察返回值如何从叶子冒泡回根。',
    code: [
      'int maxDepth(Node *node) {',
      '  if (node == NULL)',
      '    return 0;                       /* 递归出口 */',
      '  int left  = maxDepth(node->left);',
      '  int right = maxDepth(node->right);',
      '  return left > right ? left + 1 : right + 1;',
      '}'
    ],
    run: function (ctx) {
      function rec(node, depth, parentId, tag) {
        var label = 'maxDepth(' + argLabel(node, tag) + ')';
        var id = ctx.call(parentId, label, { 节点: node ? node.val : 'NULL', 层数: depth }, depth, 0, '进入 ' + label,
          { nodeId: node ? node.id : null });
        if (!node) {
          ctx.note(id, 1, '节点为空 → 命中递归出口');
          ctx.ret(id, 0, 2, '空节点深度为 0，返回给上一层');
          return 0;
        }
        ctx.note(id, 3, '先求左子树深度');
        var l = rec(node.left, depth + 1, id, '左');
        ctx.note(id, 3, '左子树返回 ' + l + '，再求右子树深度', { 左深度: l });
        var r = rec(node.right, depth + 1, id, '右');
        var result = Math.max(l, r) + 1;
        ctx.note(id, 5, '左 = ' + l + '，右 = ' + r + '，较大值 + 1 = ' + result,
          { 左深度: l, 右深度: r, 返回值: result });
        ctx.ret(id, result, 5, '把 ' + result + ' 返回给上一层');
        return result;
      }
      rec(ctx.root, 0, null, '');
    }
  };

  ALGORITHMS.countNodes = {
    key: 'countNodes', name: '统计节点总数', category: '二叉树', domain: 'tree', view: 'tree',
    inputs: ['tree'], codeLang: 'C',
    desc: '整棵树节点数 = 左子树 + 右子树 + 1（自己）。',
    code: [
      'int countNodes(Node *node) {',
      '  if (node == NULL) return 0;',
      '  int l = countNodes(node->left);',
      '  int r = countNodes(node->right);',
      '  return l + r + 1;',
      '}'
    ],
    run: function (ctx) {
      function rec(node, depth, parentId, tag) {
        var label = 'countNodes(' + argLabel(node, tag) + ')';
        var id = ctx.call(parentId, label, { 节点: node ? node.val : 'NULL' }, depth, 0, '进入 ' + label,
          { nodeId: node ? node.id : null });
        if (!node) { ctx.note(id, 1, '空节点，返回 0'); ctx.ret(id, 0, 1, '返回 0'); return 0; }
        ctx.note(id, 2, '统计左子树');
        var l = rec(node.left, depth + 1, id, '左');
        ctx.note(id, 3, '左子树有 ' + l + ' 个节点，统计右子树', { 左子树节点数: l });
        var r = rec(node.right, depth + 1, id, '右');
        var result = l + r + 1;
        ctx.note(id, 4, '左 ' + l + ' + 右 ' + r + ' + 自己 1 = ' + result, { 左: l, 右: r, 返回值: result });
        ctx.ret(id, result, 4, '返回 ' + result);
        return result;
      }
      rec(ctx.root, 0, null, '');
    }
  };

  ALGORITHMS.search = {
    key: 'search', name: '二叉树查找目标值', category: '二叉树', domain: 'tree', view: 'tree',
    inputs: ['tree', 'target'], codeLang: 'C',
    desc: '带 || 短路的查找：左子树找到后，右子树不会再被调用。',
    code: [
      'int search(Node *node, int target) {',
      '  if (node == NULL) return 0;',
      '  if (node->val == target) return 1;',
      '  return search(node->left, target)',
      '      || search(node->right, target);',
      '}'
    ],
    run: function (ctx) {
      var target = ctx.target;
      function rec(node, depth, parentId, tag) {
        var label = 'search(' + argLabel(node, tag) + ', ' + target + ')';
        var id = ctx.call(parentId, label, { 节点: node ? node.val : 'NULL', 目标: target }, depth, 0, '进入 ' + label,
          { nodeId: node ? node.id : null });
        if (!node) { ctx.note(id, 1, '空节点，查找失败'); ctx.ret(id, false, 1, '返回 0'); return false; }
        if (String(node.val) === String(target)) {
          ctx.note(id, 2, node.val + ' == ' + target + '，找到了！');
          ctx.ret(id, true, 2, '返回 1'); return true;
        }
        ctx.note(id, 3, '当前值不等，先去左子树找');
        var l = rec(node.left, depth + 1, id, '左');
        if (l) {
          ctx.note(id, 3, '左子树返回 1，|| 短路，右子树不再递归', { 左结果: 1 });
          ctx.ret(id, true, 3, '返回 1'); return true;
        }
        ctx.note(id, 4, '左子树没找到，继续递归右子树', { 左结果: 0 });
        var r = rec(node.right, depth + 1, id, '右');
        ctx.ret(id, r, 4, '返回 ' + (r ? 1 : 0)); return r;
      }
      rec(ctx.root, 0, null, '');
    }
  };

  /* ===== 数值递归类 ===== */

  ALGORITHMS.fib = {
    key: 'fib', name: '斐波那契数列', category: '数值递归', domain: 'number', view: 'generic',
    inputs: ['n'], codeLang: 'C',
    desc: '最经典的重复子问题：调用树会爆炸式展开，非常适合观察递归结构。',
    code: [
      'int fib(int n) {',
      '  if (n <= 1) return n;                 /* 递归出口 */',
      '  return fib(n - 1) + fib(n - 2);',
      '}'
    ],
    run: function (ctx) {
      function rec(n, depth, parentId) {
        var label = 'fib(' + n + ')';
        var id = ctx.call(parentId, label, { n: n }, depth, 0, '进入 ' + label,
          { n: n, depth: depth });
        if (n <= 1) {
          ctx.note(id, 1, 'n <= 1，命中递归出口');
          ctx.ret(id, n, 1, '返回 ' + n, { n: n });
          return n;
        }
        ctx.note(id, 2, '先算 fib(' + (n - 1) + ')');
        var a = rec(n - 1, depth + 1, id);
        ctx.note(id, 2, 'fib(' + (n - 1) + ') = ' + a + '，再算 fib(' + (n - 2) + ')', { 左: a });
        var b = rec(n - 2, depth + 1, id);
        var r = a + b;
        ctx.note(id, 2, fibNote(n, a, b, r), { 左: a, 右: b, 返回值: r });
        ctx.ret(id, r, 2, '返回 ' + r, { n: n });
        return r;
      }
      function fibNote(n, a, b, r) {
        return 'fib(' + (n - 1) + ')=' + a + '，fib(' + (n - 2) + ')=' + b + '，相加得 ' + r;
      }
      rec(ctx.n, 0, null);
    }
  };

  ALGORITHMS.factorial = {
    key: 'factorial', name: '阶乘', category: '数值递归', domain: 'number', view: 'generic',
    inputs: ['n'], codeLang: 'C',
    desc: '最简单的线性递归：调用链是一条直线，返回值逐级回传相乘。',
    code: [
      'int factorial(int n) {',
      '  if (n <= 1) return 1;               /* 递归出口 */',
      '  return n * factorial(n - 1);',
      '}'
    ],
    run: function (ctx) {
      function rec(n, depth, parentId) {
        var label = 'factorial(' + n + ')';
        var id = ctx.call(parentId, label, { n: n }, depth, 0, '进入 ' + label, { n: n });
        if (n <= 1) { ctx.note(id, 1, 'n <= 1，命中递归出口'); ctx.ret(id, 1, 1, '返回 1', { n: n }); return 1; }
        ctx.note(id, 2, '先算 factorial(' + (n - 1) + ')');
        var r = rec(n - 1, depth + 1, id);
        var result = n * r;
        ctx.note(id, 2, n + ' × factorial(' + (n - 1) + ')=' + n + ' × ' + r + ' = ' + result,
          { 下层返回: r, 返回值: result });
        ctx.ret(id, result, 2, '返回 ' + result, { n: n });
        return result;
      }
      rec(ctx.n, 0, null);
    }
  };

  ALGORITHMS.hanoi = {
    key: 'hanoi', name: '汉诺塔', category: '数值递归', domain: 'number', view: 'generic',
    inputs: ['n'], codeLang: 'C',
    desc: '把 n 个盘子从 A 移到 C：先移上面 n-1 个到 B，移最大的到 C，再把 n-1 个从 B 移到 C。',
    code: [
      'void hanoi(int n, char from, char to, char mid) {',
      '  if (n == 0) return;',
      '  hanoi(n - 1, from, mid, to);   /* 上面的移到中转柱 */',
      '  move(from, to);                /* 最大的移到目标柱 */',
      '  hanoi(n - 1, mid, to, from);   /* 再移回目标柱 */',
      '}'
    ],
    run: function (ctx) {
      function rec(n, from, to, mid, depth, parentId) {
        var label = 'hanoi(' + n + ',' + from + '→' + to + ')';
        var id = ctx.call(parentId, label, { n: n, from: from, to: to, mid: mid }, depth, 0, '进入 ' + label,
          { n: n, from: from, to: to, mid: mid });
        if (n === 0) { ctx.note(id, 1, 'n == 0，无需移动'); ctx.ret(id, null, 1, '返回'); return; }
        ctx.note(id, 2, '先把上面 ' + (n - 1) + ' 个盘子 ' + from + ' → ' + mid);
        rec(n - 1, from, mid, to, depth + 1, id);
        ctx.visit(id, from + '→' + to, 3, '移动盘子 ' + from + ' → ' + to, {});
        ctx.note(id, 4, '再把 ' + (n - 1) + ' 个盘子 ' + mid + ' → ' + to);
        rec(n - 1, mid, to, from, depth + 1, id);
        ctx.ret(id, null, 4, '本层结束，返回');
      }
      rec(ctx.n, 'A', 'C', 'B', 0, null);
    }
  };

  /* ===== 数组类 ===== */

  ALGORITHMS.binarySearch = {
    key: 'binarySearch', name: '二分查找', category: '数组算法', domain: 'array', view: 'array',
    inputs: ['array', 'target'], codeLang: 'C',
    desc: '每步排除一半区间。数组视图会标出当前查找区间 [l, r] 与中点 mid。',
    code: [
      'int binarySearch(int a[], int l, int r, int target) {',
      '  if (l > r) return -1;',
      '  int mid = (l + r) / 2;',
      '  if (a[mid] == target) return mid;',
      '  if (a[mid] > target)',
      '    return binarySearch(a, l, mid - 1, target);',
      '  return binarySearch(a, mid + 1, r, target);',
      '}'
    ],
    run: function (ctx) {
      var a = ctx.arr, target = ctx.target;
      function extra(l, r, mid) { return { array: a.slice(), l: l, r: r, mid: mid }; }
      function rec(l, r, depth, parentId) {
        var label = 'binarySearch(l=' + l + ', r=' + r + ')';
        var id = ctx.call(parentId, label, { l: l, r: r, target: target }, depth, 0, '进入 ' + label,
          extra(l, r, null));
        if (l > r) { ctx.note(id, 1, 'l > r，区间为空，查找失败'); ctx.ret(id, -1, 1, '返回 -1', extra(l, r, null)); return -1; }
        var mid = Math.floor((l + r) / 2);
        ctx.note(id, 2, '中点 mid = (' + l + ' + ' + r + ') / 2 = ' + mid + '，a[' + mid + '] = ' + a[mid],
          { mid: mid, 'a[mid]': a[mid] }, extra(l, r, mid));
        if (a[mid] === Number(target)) {
          ctx.note(id, 3, 'a[mid] == target，找到了下标 ' + mid);
          ctx.ret(id, mid, 3, '返回 ' + mid, extra(l, r, mid)); return mid;
        }
        if (a[mid] > Number(target)) {
          ctx.note(id, 4, 'a[mid] > target，去左半区间 [l, mid-1]', {}, extra(l, r, mid));
          var v = rec(l, mid - 1, depth + 1, id);
          ctx.ret(id, v, 5, '返回 ' + v, extra(l, r, mid)); return v;
        }
        ctx.note(id, 6, 'a[mid] < target，去右半区间 [mid+1, r]', {}, extra(l, r, mid));
        var v2 = rec(mid + 1, r, depth + 1, id);
        ctx.ret(id, v2, 6, '返回 ' + v2, extra(l, r, mid)); return v2;
      }
      rec(0, a.length - 1, 0, null);
    }
  };

  ALGORITHMS.bubbleSort = {
    key: 'bubbleSort', name: '冒泡排序', category: '数组算法', domain: 'array', view: 'array',
    inputs: ['array'], codeLang: 'C',
    desc: '非递归算法也能演示：用同一个 trace 框架逐步记录比较与交换，数组视图实时更新。',
    code: [
      'void bubbleSort(int a[], int n) {',
      '  for (int i = 0; i < n - 1; i++)',
      '    for (int j = 0; j < n - 1 - i; j++)',
      '      if (a[j] > a[j + 1])',
      '        swap(&a[j], &a[j + 1]);',
      '}'
    ],
    run: function (ctx) {
      var a = ctx.arr.slice(), n = a.length;
      function ex(j) { return { array: a.slice(), comparing: j == null ? [] : [j, j + 1], sortedFrom: n - 1 }; }
      var id = ctx.call(null, 'bubbleSort(a, ' + n + ')', { n: n }, 0, 0, '进入冒泡排序', ex(null));
      var swapped = true, round = 0;
      while (swapped && round < n - 1) {
        swapped = false;
        ctx.note(id, 1, '第 ' + (round + 1) + ' 轮：从下标 0 扫到 ' + (n - 2 - round), { 轮次: round + 1 }, ex(null));
        for (var j = 0; j < n - 1 - round; j++) {
          ctx.note(id, 3, '比较 a[' + j + ']=' + a[j] + ' 与 a[' + (j + 1) + ']=' + a[j + 1],
            { j: j, 'a[j]': a[j], 'a[j+1]': a[j + 1] }, ex(j));
          if (a[j] > a[j + 1]) {
            var t = a[j]; a[j] = a[j + 1]; a[j + 1] = t;
            swapped = true;
            ctx.note(id, 4, 'a[' + j + '] > a[' + (j + 1) + ']，交换 → [' + a.join(', ') + ']', {}, ex(j));
          }
        }
        round++;
      }
      ctx.note(id, 4, '排序完成：[' + a.join(', ') + ']', {}, ex(null));
      ctx.ret(id, a, 4, '返回排序后的数组', ex(null));
    }
  };

  /* ===== 自定义函数（JavaScript，可直接运行） ===== */

  ALGORITHMS.custom = {
    key: 'custom', name: '自定义函数', category: '自定义', domain: 'custom', view: 'generic',
    inputs: ['custom'], codeLang: 'JavaScript',
    desc: '粘贴一个 JavaScript 函数 + 实参，引擎自动插桩记录每次调用与返回，实现任意函数的可视化。',
    code: [
      'function fib(n) {',
      '  if (n <= 1) return n;',
      '  return fib(n - 1) + fib(n - 2);',
      '}'
    ],
    run: function (ctx) {
      runCustom(ctx);
    }
  };

  function runCustom(ctx) {
    var source = String(ctx.customCode || '');
    var m = source.match(/function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{([\s\S]*)\}/);
    if (!m) throw new Error('请按 function 函数名(参数) { ... } 的格式编写');
    var name = m[1], params = m[2].split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var bodyLines = m[3].replace(/^\n|\n$/g, '').split('\n');
    var codeLines = ['function ' + name + '(' + params.join(', ') + ') {'].concat(bodyLines).concat(['}']);

    var args = parseArray(ctx.customArgs);
    var stackIds = [], currentId = null, logged = {};

    var api = {
      cur: function () { return currentId; },
      retv: function (id, line, value) {
        if (id) {
          ctx.note(id, line, '准备返回 ' + fmt(value), {});
          ctx.ret(id, value, line, '返回 ' + fmt(value));
          logged[id] = true;
        }
        return value;
      }
    };

    // 对 return 语句插桩，让代码行高亮能落到具体行
    var bodyExec = bodyLines.map(function (line, i) {
      var ln = i + 1;
      return line
        .replace(/\breturn\s+([^;]+);/, function (_, expr) {
          return 'return __ctx.retv(__ctx.cur(), ' + ln + ', ' + expr + ');';
        })
        .replace(/\breturn\s*;/, function () {
          return 'return __ctx.retv(__ctx.cur(), ' + ln + ', undefined);';
        });
    }).join('\n');

    var original;
    var wrapped = function () {
      var values = Array.prototype.slice.call(arguments);
      var vars = {};
      params.forEach(function (p, i) { vars[p] = values[i]; });
      var label = name + '(' + values.map(fmt).join(', ') + ')';
      var parentId = stackIds.length ? stackIds[stackIds.length - 1] : null;
      var id = ctx.call(parentId, label, vars, stackIds.length, 0, '进入 ' + label,
        { args: values.map(fmt) });
      stackIds.push(id); currentId = id;
      var result;
      try { result = original.apply(null, values); }
      catch (e) { throw e; }
      finally {
        if (id && !logged[id]) ctx.ret(id, result, codeLines.length - 1, '返回 ' + fmt(result));
        stackIds.pop();
        currentId = stackIds.length ? stackIds[stackIds.length - 1] : null;
      }
      return result;
    };

    original = new Function(name, '__ctx', 'return function(' + params.join(', ') + ') {\n' + bodyExec + '\n};')(wrapped, api);
    ctx.setCode(codeLines);
    wrapped.apply(null, args);
  }

  /* ---------------- 对外入口 ---------------- */

  function generateTrace(options) {
    var algo = ALGORITHMS[options.algoKey];
    if (!algo) throw new Error('未知算法：' + options.algoKey);

    var tracer = createTracer();
    var customCodeLines = null;
    tracer.setCode = function (lines) { customCodeLines = lines; };

    if (algo.inputs.indexOf('tree') >= 0) tracer.root = buildTree(parseArray(options.treeText));
    if (algo.inputs.indexOf('n') >= 0) tracer.n = parseInt(options.nText, 10) || 0;
    if (algo.inputs.indexOf('array') >= 0) tracer.arr = parseNumberArray(options.arrText);
    if (algo.inputs.indexOf('target') >= 0) tracer.target = options.target;
    if (algo.inputs.indexOf('custom') >= 0) {
      tracer.customCode = options.customCode;
      tracer.customArgs = options.customArgs;
    }

    algo.run(tracer);
    layoutCallTree(tracer.callTree);

    return {
      steps: tracer.steps,
      callTree: tracer.callTree,
      algo: algo,
      code: customCodeLines || algo.code,
      viewType: algo.view,
      model: algo.view === 'tree' ? layoutTree(tracer.root) : (tracer.arr || null),
      output: tracer.getOutput()
    };
  }

  global.RecursionEngine = {
    ALGORITHMS: ALGORITHMS,
    generateTrace: generateTrace,
    parseArray: parseArray,
    parseNumberArray: parseNumberArray,
    buildTree: buildTree,
    layoutTree: layoutTree,
    fmt: fmt
  };
})(typeof window !== 'undefined' ? window : globalThis);
