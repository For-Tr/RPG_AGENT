/**
 * InkFlowEditor.js
 * Ink 脚本可视化流程图编辑器
 *
 * 核心功能：
 *   - 节点 CRUD（台词、选择、战斗、区域、结束）
 *   - 画布拖拽与连线（SVG 箭头）
 *   - 双向同步：图 ↔ Ink 脚本文本
 *   - 从 GameController checkpoints 导入历史
 *
 * 数据模型（InkNode）：
 * {
 *   id:       string,
 *   type:     'dialog'|'choice'|'battle'|'zone'|'end',
 *   content:  string,
 *   speaker:  string,
 *   choices:  string[],       // type=choice 时有效
 *   x:        number,         // 画布坐标
 *   y:        number,
 *   outEdges: { label: string, toId: string }[]  // 出边（可多条）
 * }
 */

export class InkFlowEditor {
  /**
   * @param {object} options
   * @param {HTMLElement} options.container        流程图画布 DOM
   * @param {HTMLElement} options.inkPreviewEl     Ink 预览文本框
   * @param {function}    [options.onScriptChange] (inkScript: string) => void
   */
  constructor({ container, inkPreviewEl, onScriptChange = null }) {
    this._container     = container
    this._inkPreviewEl  = inkPreviewEl
    this.onScriptChange = onScriptChange

    // 节点表
    this._nodes = new Map()   // id → InkNode
    this._nodeIdSeq = 0

    // 连线表（SVG）
    this._edges = []          // [{ fromId, toId, label, el }]

    // 选中状态
    this._selectedNodeId = null
    this.onNodeSelect = null  // (node | null) => void

    // 画布偏移（拖拽画布）
    this._panX = 0
    this._panY = 0
    this._panning = false
    this._panStart = { x: 0, y: 0 }

    // 连线绘制状态
    this._drawingEdge = null   // { fromId, fromEl, svgLine }

    this._setupCanvas()
  }

  // ──────────────────────────────────────────────
  // 初始化
  // ──────────────────────────────────────────────

  _setupCanvas() {
    this._container.style.position = 'relative'
    this._container.style.overflow = 'hidden'
    this._container.style.cursor   = 'grab'

    // SVG 层（放连线箭头）
    this._svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    this._svg.style.cssText = `
      position:absolute; inset:0; width:100%; height:100%;
      pointer-events:none; z-index:1;
    `
    // 定义箭头
    this._svg.innerHTML = `
      <defs>
        <marker id="arrowhead" markerWidth="10" markerHeight="7"
          refX="9" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill="#7ecfff" opacity="0.7"/>
        </marker>
        <marker id="arrowhead-selected" markerWidth="10" markerHeight="7"
          refX="9" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill="#ffcf7e"/>
        </marker>
      </defs>
    `
    this._container.appendChild(this._svg)

    // 节点层
    this._nodeLayer = document.createElement('div')
    this._nodeLayer.style.cssText = `
      position:absolute; inset:0; width:100%; height:100%;
      pointer-events:none; z-index:2;
    `
    this._container.appendChild(this._nodeLayer)

    // 背景网格点
    this._container.style.backgroundImage = `
      radial-gradient(circle, rgba(100,150,255,0.15) 1px, transparent 1px)
    `
    this._container.style.backgroundSize = '28px 28px'

    // 画布拖拽（Pan）
    this._container.addEventListener('mousedown', (e) => {
      if (e.target === this._container || e.target === this._svg || e.target === this._nodeLayer) {
        this._panning = true
        this._panStart = { x: e.clientX - this._panX, y: e.clientY - this._panY }
        this._container.style.cursor = 'grabbing'
        this._selectNode(null)
      }
    })

    document.addEventListener('mousemove', (e) => {
      if (this._panning) {
        this._panX = e.clientX - this._panStart.x
        this._panY = e.clientY - this._panStart.y
        this._applyPan()
      }
      if (this._drawingEdge) {
        this._updateDrawingEdge(e)
      }
    })

    document.addEventListener('mouseup', () => {
      this._panning = false
      this._container.style.cursor = 'grab'
      if (this._drawingEdge) {
        this._cancelDrawingEdge()
      }
    })
  }

  _applyPan() {
    this._nodeLayer.style.transform = `translate(${this._panX}px, ${this._panY}px)`
    // SVG 需要更新所有线的坐标
    this._redrawEdges()
  }

  // ──────────────────────────────────────────────
  // 节点 CRUD
  // ──────────────────────────────────────────────

  /**
   * 新建节点
   * @param {object} data  { type, content, speaker, choices, x, y }
   * @returns {string}  新节点 id
   */
  addNode(data = {}) {
    const id = `node_${++this._nodeIdSeq}`
    const node = {
      id,
      type:     data.type    || 'dialog',
      content:  data.content || '',
      speaker:  data.speaker || '',
      choices:  data.choices || [],
      x:        data.x ?? (80 + Math.random() * 300),
      y:        data.y ?? (80 + Math.random() * 200),
      outEdges: data.outEdges || []
    }
    this._nodes.set(id, node)
    this._renderNode(node)
    this._refreshScript()
    return id
  }

  /**
   * 更新节点数据
   */
  updateNode(id, patch) {
    const node = this._nodes.get(id)
    if (!node) return
    Object.assign(node, patch)
    // 重新渲染
    const el = this._nodeLayer.querySelector(`[data-node-id="${id}"]`)
    if (el) el.remove()
    this._renderNode(node)
    this._redrawEdges()
    this._refreshScript()
  }

  /**
   * 删除节点（同时删除相关边）
   */
  deleteNode(id) {
    this._nodes.delete(id)
    const el = this._nodeLayer.querySelector(`[data-node-id="${id}"]`)
    if (el) el.remove()
    // 删除所有指向该节点的边
    for (const [, n] of this._nodes) {
      n.outEdges = n.outEdges.filter(e => e.toId !== id)
    }
    this._redrawEdges()
    if (this._selectedNodeId === id) this._selectNode(null)
    this._refreshScript()
  }

  /**
   * 添加连线
   */
  addEdge(fromId, toId, label = '') {
    const from = this._nodes.get(fromId)
    if (!from) return
    // 避免重复
    if (from.outEdges.some(e => e.toId === toId && e.label === label)) return
    from.outEdges.push({ label, toId })
    this._redrawEdges()
    this._refreshScript()
  }

  /**
   * 获取当前选中节点
   */
  getSelectedNode() {
    return this._selectedNodeId ? this._nodes.get(this._selectedNodeId) : null
  }

  /**
   * 清空所有节点
   */
  clear() {
    this._nodes.clear()
    this._nodeLayer.innerHTML = ''
    this._edges = []
    this._svg.querySelectorAll('line,path,text').forEach(el => el.remove())
    this._selectedNodeId = null
    this._refreshScript()
  }

  // ──────────────────────────────────────────────
  // 节点渲染
  // ──────────────────────────────────────────────

  _renderNode(node) {
    const TYPE_STYLE = {
      dialog:  { bg: 'rgba(20,30,60,0.9)',  border: '#7ecfff', icon: '💬' },
      choice:  { bg: 'rgba(30,20,60,0.9)',  border: '#b87fff', icon: '🔀' },
      battle:  { bg: 'rgba(40,10,20,0.9)',  border: '#ff6b6b', icon: '⚔' },
      zone:    { bg: 'rgba(10,30,20,0.9)',  border: '#6bff9e', icon: '🗺' },
      end:     { bg: 'rgba(10,10,10,0.9)',  border: '#888',    icon: '🏁' },
      gm_hook: { bg: 'rgba(40,30,10,0.9)',  border: '#ffcf7e', icon: '🎭' },
    }
    const style = TYPE_STYLE[node.type] || TYPE_STYLE.dialog

    const el = document.createElement('div')
    el.dataset.nodeId = node.id
    el.style.cssText = `
      position: absolute;
      left: ${node.x}px; top: ${node.y}px;
      min-width: 160px; max-width: 220px;
      background: ${style.bg};
      border: 2px solid ${style.border};
      border-radius: 10px;
      padding: 10px 14px;
      pointer-events: all;
      cursor: pointer;
      user-select: none;
      box-shadow: 0 2px 12px rgba(0,0,0,0.4);
      transition: box-shadow 0.15s, border-color 0.15s;
    `

    const label = node.content
      ? (node.content.length > 40 ? node.content.slice(0, 40) + '…' : node.content)
      : '（空节点）'

    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;">
        <span style="font-size:1rem">${style.icon}</span>
        <span style="font-size:0.7rem;color:${style.border};opacity:0.8;text-transform:uppercase">${node.type}</span>
        ${node.speaker ? `<span style="font-size:0.7rem;color:#aac8ff;margin-left:auto">@${node.speaker}</span>` : ''}
      </div>
      <div style="font-size:0.8rem;color:#d0e4ff;line-height:1.4">${escHtml(label)}</div>
      ${node.type === 'choice' && node.choices.length > 0
        ? `<div style="margin-top:8px">${node.choices.map(c =>
            `<div style="font-size:0.7rem;color:#b0a0e0;padding:2px 0">▸ ${escHtml(c)}</div>`
          ).join('')}</div>`
        : ''
      }
      <!-- 连出按钮 -->
      <div class="node-connect-btn" title="拖拽连线到目标节点" style="
        position:absolute; right:-10px; top:50%; transform:translateY(-50%);
        width:20px; height:20px; border-radius:50%;
        background:${style.border}; color:#000;
        display:flex; align-items:center; justify-content:center;
        font-size:12px; cursor:crosshair; pointer-events:all;
        z-index:3;
      ">→</div>
    `

    // 拖拽节点
    let dragging = false
    let dragStart = { mx: 0, my: 0, nx: node.x, ny: node.y }

    el.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('node-connect-btn')) {
        // 开始绘制连线
        e.stopPropagation()
        this._startDrawingEdge(node.id, e)
        return
      }
      e.stopPropagation()
      dragging = true
      dragStart = { mx: e.clientX, my: e.clientY, nx: node.x, ny: node.y }
      this._selectNode(node.id)
    })

    document.addEventListener('mousemove', (e) => {
      if (!dragging) return
      const dx = e.clientX - dragStart.mx
      const dy = e.clientY - dragStart.my
      node.x = dragStart.nx + dx
      node.y = dragStart.ny + dy
      el.style.left = node.x + 'px'
      el.style.top  = node.y + 'px'
      this._redrawEdges()
    })

    document.addEventListener('mouseup', () => {
      dragging = false
    })

    // 连线目标：mouseup 在节点上时完成连线
    el.addEventListener('mouseup', (e) => {
      if (this._drawingEdge && this._drawingEdge.fromId !== node.id) {
        this.addEdge(this._drawingEdge.fromId, node.id, '')
        this._cancelDrawingEdge()
        e.stopPropagation()
      }
    })

    this._nodeLayer.appendChild(el)
    this._updateNodeSelectedStyle(el, node.id === this._selectedNodeId)
  }

  _updateNodeSelectedStyle(el, selected) {
    el.style.boxShadow = selected
      ? '0 0 0 3px #ffcf7e, 0 4px 20px rgba(255,200,100,0.3)'
      : '0 2px 12px rgba(0,0,0,0.4)'
  }

  _selectNode(id) {
    // 取消旧选中
    if (this._selectedNodeId) {
      const oldEl = this._nodeLayer.querySelector(`[data-node-id="${this._selectedNodeId}"]`)
      if (oldEl) this._updateNodeSelectedStyle(oldEl, false)
    }
    this._selectedNodeId = id
    if (id) {
      const el = this._nodeLayer.querySelector(`[data-node-id="${id}"]`)
      if (el) this._updateNodeSelectedStyle(el, true)
    }
    this.onNodeSelect?.(id ? this._nodes.get(id) : null)
  }

  // ──────────────────────────────────────────────
  // 连线绘制
  // ──────────────────────────────────────────────

  _startDrawingEdge(fromId, e) {
    const svgLine = document.createElementNS('http://www.w3.org/2000/svg', 'line')
    svgLine.setAttribute('stroke', '#ffcf7e')
    svgLine.setAttribute('stroke-width', '2')
    svgLine.setAttribute('stroke-dasharray', '6,3')
    this._svg.appendChild(svgLine)

    const fromNode = this._nodes.get(fromId)
    const fromEl   = this._nodeLayer.querySelector(`[data-node-id="${fromId}"]`)
    const rect     = fromEl?.getBoundingClientRect()
    const cRect    = this._container.getBoundingClientRect()
    const cx       = (rect?.left || 0) + (rect?.width || 0) / 2 - cRect.left
    const cy       = (rect?.top  || 0) + (rect?.height || 0) / 2 - cRect.top

    svgLine.setAttribute('x1', cx)
    svgLine.setAttribute('y1', cy)
    svgLine.setAttribute('x2', e.clientX - cRect.left)
    svgLine.setAttribute('y2', e.clientY - cRect.top)

    this._drawingEdge = { fromId, svgLine, startX: cx, startY: cy }
  }

  _updateDrawingEdge(e) {
    if (!this._drawingEdge) return
    const cRect = this._container.getBoundingClientRect()
    this._drawingEdge.svgLine.setAttribute('x2', e.clientX - cRect.left)
    this._drawingEdge.svgLine.setAttribute('y2', e.clientY - cRect.top)
  }

  _cancelDrawingEdge() {
    if (this._drawingEdge?.svgLine) {
      this._drawingEdge.svgLine.remove()
    }
    this._drawingEdge = null
  }

  // ──────────────────────────────────────────────
  // 连线渲染
  // ──────────────────────────────────────────────

  _redrawEdges() {
    // 清除旧连线
    this._svg.querySelectorAll('.edge-line,.edge-label').forEach(el => el.remove())

    const cRect = this._container.getBoundingClientRect()

    for (const [fromId, node] of this._nodes) {
      for (const edge of node.outEdges) {
        const toNode = this._nodes.get(edge.toId)
        if (!toNode) continue

        const fromEl = this._nodeLayer.querySelector(`[data-node-id="${fromId}"]`)
        const toEl   = this._nodeLayer.querySelector(`[data-node-id="${edge.toId}"]`)
        if (!fromEl || !toEl) continue

        const fr = fromEl.getBoundingClientRect()
        const tr = toEl.getBoundingClientRect()

        const x1 = fr.right - cRect.left
        const y1 = fr.top + fr.height / 2 - cRect.top
        const x2 = tr.left - cRect.left
        const y2 = tr.top + tr.height / 2 - cRect.top

        // 贝塞尔曲线
        const mx = (x1 + x2) / 2
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
        path.classList.add('edge-line')
        path.setAttribute('d', `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`)
        path.setAttribute('stroke', '#7ecfff')
        path.setAttribute('stroke-width', '1.5')
        path.setAttribute('fill', 'none')
        path.setAttribute('opacity', '0.6')
        path.setAttribute('marker-end', 'url(#arrowhead)')
        this._svg.appendChild(path)

        // 边标签
        if (edge.label) {
          const text = document.createElementNS('http://www.w3.org/2000/svg', 'text')
          text.classList.add('edge-label')
          text.setAttribute('x', mx)
          text.setAttribute('y', (y1 + y2) / 2 - 4)
          text.setAttribute('text-anchor', 'middle')
          text.setAttribute('fill', '#a0c8ff')
          text.setAttribute('font-size', '11')
          text.textContent = edge.label
          this._svg.appendChild(text)
        }
      }
    }
  }

  // ──────────────────────────────────────────────
  // Ink 脚本生成
  // ──────────────────────────────────────────────

  /**
   * 将当前节点图转为 Ink 脚本
   */
  toInkScript() {
    if (this._nodes.size === 0) return '// 空脚本 —— 请在编辑器中添加节点'

    const lines = []

    // 全局变量声明
    lines.push('VAR game_result = ""')
    lines.push('VAR game_data   = ""')
    lines.push('')

    // 起始跳转（找无入边的节点作为起点）
    const allTargets = new Set()
    for (const [, n] of this._nodes) {
      for (const e of n.outEdges) allTargets.add(e.toId)
    }
    const startNodes = [...this._nodes.keys()].filter(id => !allTargets.has(id))

    if (startNodes.length > 0) {
      lines.push(`-> ${startNodes[0]}`)
      lines.push('')
    }

    // 输出每个节点
    for (const [id, node] of this._nodes) {
      lines.push(`=== ${id} ===`)

      switch (node.type) {
        case 'dialog': {
          if (node.speaker) lines.push(`${node.speaker}: ${node.content || '…'}`)
          else              lines.push(node.content || '…')

          if (node.outEdges.length === 1) {
            lines.push(`-> ${node.outEdges[0].toId}`)
          } else if (node.outEdges.length === 0) {
            lines.push('-> END')
          }
          break
        }

        case 'choice': {
          if (node.content) lines.push(node.content)

          const choiceTexts = node.choices.length > 0
            ? node.choices
            : (node.outEdges.map(e => e.label || '继续'))

          for (let i = 0; i < node.outEdges.length; i++) {
            const text = choiceTexts[i] || `选项${i + 1}`
            lines.push(`* ${text}`)
            lines.push(`    -> ${node.outEdges[i].toId}`)
          }
          if (node.outEdges.length === 0) lines.push('-> END')
          break
        }

        case 'battle': {
          lines.push(`# game: battle_${id} difficulty=normal`)
          lines.push(`{ game_result == "win":`)
          if (node.outEdges[0]) lines.push(`    -> ${node.outEdges[0].toId}`)
          else                   lines.push(`    -> END`)
          lines.push(`- else:`)
          if (node.outEdges[1]) lines.push(`    -> ${node.outEdges[1].toId}`)
          else                   lines.push(`    -> END`)
          lines.push(`}`)
          break
        }

        case 'zone': {
          lines.push(`// 进入区域: ${node.content || id}`)
          if (node.outEdges.length === 1) lines.push(`-> ${node.outEdges[0].toId}`)
          else                            lines.push('-> END')
          break
        }

        case 'end': {
          lines.push(node.content || '（故事结束）')
          lines.push('-> END')
          break
        }

        default: {
          lines.push(node.content || '…')
          if (node.outEdges[0]) lines.push(`-> ${node.outEdges[0].toId}`)
          else                   lines.push('-> END')
        }
      }

      lines.push('')
    }

    return lines.join('\n')
  }

  _refreshScript() {
    const script = this.toInkScript()
    if (this._inkPreviewEl) {
      this._inkPreviewEl.textContent = script
    }
    this.onScriptChange?.(script)
  }

  // ──────────────────────────────────────────────
  // 导入：从 checkpoints 恢复
  // ──────────────────────────────────────────────

  /**
   * 从 GameController.getCheckpoints() 导入流程图
   */
  importFromCheckpoints(checkpoints) {
    this.clear()
    if (!checkpoints || checkpoints.length === 0) return

    let prevId = null
    let y = 60

    for (const cp of checkpoints) {
      const nodeId = this.addNode({
        type:    cp.chosenIndex >= 0 ? 'choice' : 'dialog',
        content: cp.contextText || '…',
        choices: cp.choices.map(c => c.text),
        x:       80,
        y
      })

      if (prevId) this.addEdge(prevId, nodeId, '')
      prevId = nodeId
      y += 140
    }
  }

  /**
   * 从 Ink 脚本解析恢复（简易版，识别 knot 和文本）
   */
  importFromInkScript(script) {
    this.clear()
    if (!script) return

    const lines  = script.split('\n')
    let curId    = null
    let y        = 60

    for (const raw of lines) {
      const line = raw.trim()

      // 新 knot
      const knotMatch = line.match(/^===\s*(\w+)\s*===$/)
      if (knotMatch) {
        curId = knotMatch[1]
        if (!this._nodes.has(curId)) {
          this.addNode({ id: curId, type: 'dialog', content: '', x: 80, y })
          // 覆盖掉自动生成的 id，直接用 knot 名称
          const added = this._nodes.get(`node_${this._nodeIdSeq}`)
          if (added) {
            this._nodes.delete(`node_${this._nodeIdSeq}`)
            added.id = curId
            this._nodes.set(curId, added)
          }
          y += 140
        }
        continue
      }

      if (!curId) continue

      const node = this._nodes.get(curId)
      if (!node) continue

      // 选项行
      if (line.startsWith('* ')) {
        node.type = 'choice'
        node.choices = node.choices || []
        node.choices.push(line.slice(2).trim())
        continue
      }

      // 跳转
      const gotoMatch = line.match(/^->\s*(\w+)/)
      if (gotoMatch && gotoMatch[1] !== 'END' && gotoMatch[1] !== 'DONE') {
        node.outEdges.push({ label: '', toId: gotoMatch[1] })
        continue
      }

      // 文本内容（取第一行非空）
      if (line && !line.startsWith('#') && !line.startsWith('//') && !line.startsWith('VAR') && !node.content) {
        node.content = line
      }
    }

    // 重新渲染所有节点（clear 已清空）
    for (const [, node] of this._nodes) {
      this._renderNode(node)
    }
    this._redrawEdges()
    this._refreshScript()
  }
}

// 工具函数
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
