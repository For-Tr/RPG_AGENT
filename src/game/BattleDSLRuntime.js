/**
 * BattleDSLRuntime.js
 *
 * 将 LLM 输出的紧凑 BattleDSL（JSON，约 100 tokens）编译为完整的 Phaser 3 Scene。
 *
 * DSL Schema:
 * {
 *   "type":   "turn"|"qte"|"parry"|"combo"|"survive",
 *   "theme":  "cyber"|"fantasy"|"wuxia"|"scifi"|"dark",
 *   "arena":  "city"|"ruins"|"dungeon"|"forest"|"void",
 *   "enemy": {
 *     "name":    string,   // 敌人名（≤8字）
 *     "shape":   "human"|"beast"|"mech"|"ghost"|"boss",
 *     "hp":      number,   // 血量倍率 0.5-3.0
 *     "atk":     number,   // 攻击倍率 0.5-2.0
 *     "special": null|"shield"|"regen"|"split"|"berserk"
 *   },
 *   "win":    "deplete"|"survive"|"escape",
 *   "rounds": null|number, // survive 时的目标回合数
 *   "open":   string,      // 开场台词（≤20字）
 *   "win_line":  string,   // 胜利台词（≤15字）
 *   "lose_line": string    // 失败台词（≤15字）
 * }
 *
 * 使用：dslToSceneCode(dsl, ctx) → JS 字符串
 */

// 主题配色表
const THEMES = {
  cyber:   { bg: '0x050810', grid: '0x001a33', accent: '#00d4ff', accentHex: '0x00d4ff', enemy: '#ff2244', player: '#00aaff', panel: '0x0a1a2a', uiText: '#b0d8f0' },
  fantasy: { bg: '0x120a05', grid: '0x2a1500', accent: '#ffaa33', accentHex: '0xffaa33', enemy: '#cc3322', player: '#ddaa22', panel: '0x1a1005', uiText: '#f0d8aa' },
  wuxia:   { bg: '0x08101a', grid: '0x0a1520', accent: '#44ddcc', accentHex: '0x44ddcc', enemy: '#cc4444', player: '#44aacc', panel: '0x0a1520', uiText: '#cceeee' },
  scifi:   { bg: '0x020a08', grid: '0x051510', accent: '#22ff88', accentHex: '0x22ff88', enemy: '#ff6600', player: '#00ff88', panel: '0x051510', uiText: '#aaffcc' },
  dark:    { bg: '0x050505', grid: '0x0d0d0d', accent: '#aa44ff', accentHex: '0xaa44ff', enemy: '#ff4488', player: '#8844cc', panel: '0x0a050f', uiText: '#ccaaee' },
}

// 场地背景代码片段
const ARENA_CODE = {
  city: `
    for(var _i=0;_i<9;_i++){
      var _bh=60+Math.floor(Math.random()*120),_bw=28+Math.floor(Math.random()*40)
      this.add.rectangle(W*(_i/8),H-_bh/2,_bw,_bh,parseInt(T.grid)).setAlpha(0.7).setDepth(1)
    }
    this.add.rectangle(W/2,H*0.68,W,1,parseInt(T.accentHex)).setAlpha(0.25).setDepth(2)
  `,
  ruins: `
    for(var _i=0;_i<7;_i++){
      var _ch=50+Math.floor(Math.random()*100)
      this.add.rectangle(W*(_i/6+0.05),H-_ch/2,14,_ch,0x445544).setAlpha(0.45).setDepth(1)
    }
  `,
  dungeon: `
    var _dg=this.add.graphics().setDepth(1)
    _dg.lineStyle(1,parseInt(T.accentHex),0.06)
    for(var _y=0;_y<H;_y+=20){for(var _x=(_y%40===0?0:15);_x<W;_x+=30){_dg.strokeRect(_x,_y,30,20)}}
    var _f1=this.add.circle(W*0.12,H*0.45,7,0xff6600).setDepth(3)
    var _f2=this.add.circle(W*0.88,H*0.45,7,0xff6600).setDepth(3)
    this.tweens.add({targets:[_f1,_f2],scaleX:{from:0.8,to:1.2},duration:280,yoyo:true,repeat:-1})
  `,
  forest: `
    for(var _i=0;_i<12;_i++){
      var _tx=W*(_i/11),_th=70+Math.floor(Math.random()*60)
      var _tg=this.add.graphics().setDepth(1)
      _tg.fillStyle(0x0a1a0a,0.6)
      _tg.fillTriangle(_tx-18,H*0.72,_tx+18,H*0.72,_tx,H*0.72-_th)
    }
  `,
  void: `
    var _vg=this.add.graphics().setDepth(1)
    for(var _i=0;_i<40;_i++){
      _vg.fillStyle(parseInt(T.accentHex),Math.random()*0.3+0.05)
      _vg.fillCircle(Math.random()*W,Math.random()*H,Math.random()*3+1)
    }
    _vg.lineStyle(1,parseInt(T.accentHex),0.12)
    _vg.strokeCircle(W/2,H/2,H*0.35)
  `,
}

// 敌人形态
const ENEMY_SHAPES = {
  human: `
    var _body=this.add.graphics().setDepth(5)
    _body.fillStyle(parseInt(T.accentHex),0.9)
    _body.fillCircle(0,-38,14)
    _body.fillRect(-10,-30,20,34)
    _body.fillRect(-18,-28,8,28)
    _body.fillRect(10,-28,8,28)
    _body.fillRect(-12,4,10,30)
    _body.fillRect(2,4,10,30)
    var _enemyObj=this.add.container(W/2,H*0.28,[_body]).setDepth(5)
  `,
  beast: `
    var _bg=this.add.graphics().setDepth(5)
    _bg.fillStyle(0xaa3322,0.9)
    _bg.fillEllipse(0,0,50,30)
    _bg.fillCircle(28,-8,18)
    _bg.fillTriangle(38,-20,50,-30,42,-12)
    _bg.fillRect(-28,10,10,22)
    _bg.fillRect(15,10,10,22)
    var _enemyObj=this.add.container(W/2,H*0.3,[_bg]).setDepth(5)
    this.tweens.add({targets:_enemyObj,y:H*0.3-5,duration:600,yoyo:true,repeat:-1,ease:'Sine'})
  `,
  mech: `
    var _mg=this.add.graphics().setDepth(5)
    _mg.fillStyle(0x445566,0.95)
    _mg.fillRect(-22,-40,44,36)
    _mg.fillRect(-28,-36,8,28)
    _mg.fillRect(20,-36,8,28)
    _mg.fillRect(-14,-4,28,24)
    _mg.fillRect(-16,20,12,20)
    _mg.fillRect(4,20,12,20)
    _mg.fillStyle(parseInt(T.accentHex),1)
    _mg.fillRect(-8,-32,16,6)
    var _enemyObj=this.add.container(W/2,H*0.28,[_mg]).setDepth(5)
  `,
  ghost: `
    var _gg=this.add.graphics().setDepth(5)
    _gg.fillStyle(0xaaaaff,0.55)
    _gg.fillEllipse(0,-20,36,50)
    _gg.fillRect(-18,8,36,20)
    _gg.fillCircle(-10,-22,5)
    _gg.fillCircle(10,-22,5)
    var _enemyObj=this.add.container(W/2,H*0.28,[_gg]).setDepth(5)
    this.tweens.add({targets:_enemyObj,y:{from:H*0.28-8,to:H*0.28+8},duration:1400,yoyo:true,repeat:-1,ease:'Sine'})
  `,
  boss: `
    var _boss=this.add.graphics().setDepth(5)
    _boss.fillStyle(parseInt(T.accentHex),0.15)
    _boss.fillCircle(0,0,55)
    _boss.fillStyle(0x220011,0.95)
    _boss.fillRect(-30,-50,60,70)
    _boss.fillCircle(0,-60,24)
    _boss.fillRect(-46,-42,16,50)
    _boss.fillRect(30,-42,16,50)
    _boss.fillRect(-20,20,16,32)
    _boss.fillRect(4,20,16,32)
    _boss.fillStyle(parseInt(T.accentHex),1)
    _boss.fillCircle(0,-58,8)
    var _enemyObj=this.add.container(W/2,H*0.25,[_boss]).setDepth(5)
  `,
}

// ─────────────────────────────────────────────────────────
// 机制代码生成器
// ─────────────────────────────────────────────────────────

function buildTurnMech(dsl, T, diff) {
  const baseHp = Math.round(100 * (dsl.enemy?.hp || 1))
  const baseAtk = Math.round(12 * (dsl.enemy?.atk || 1))
  const special = dsl.enemy?.special || 'none'
  const winLine = (dsl.win_line || '胜利！').slice(0, 20)
  const loseLine = (dsl.lose_line || '失败…').slice(0, 20)

  return `
    // 回合制状态
    var _s = {
      pHp: 100, eHp: ${baseHp} * diff, eHpMax: ${baseHp} * diff,
      round: 1, busy: false, shield: ${special === 'shield'}
    }
    // 血条
    var _eBarBg = this.add.rectangle(W/2, H*0.56, W*0.6, 8, 0x333333).setDepth(7)
    var _eBar = this.add.rectangle(W*0.2, H*0.56, W*0.6, 8, parseInt(T.accentHex)).setOrigin(0, 0.5).setDepth(8)
    var _eTxt = this.add.text(W/2, H*0.6, 'HP: ' + Math.round(_s.eHp), {fontSize:'10px', color:T.uiText}).setOrigin(0.5).setDepth(8)

    var _pBarBg = this.add.rectangle(W/2, H*0.92, W*0.6, 8, 0x333333).setDepth(7)
    var _pBar = this.add.rectangle(W*0.2, H*0.92, W*0.6, 8, 0x4488ff).setOrigin(0, 0.5).setDepth(8)
    var _pTxt = this.add.text(W/2, H*0.96, 'HP: 100', {fontSize:'10px', color:t.uiText}).setOrigin(0.5).setDepth(8)

    var _statusTxt = this.add.text(W/2, H*0.68, '回合 1 — 你的行动', {fontSize:'13px', color:T.accent}).setOrigin(0.5).setDepth(8)

    // 按钮
    var _self = this
    var _btnAtk = this.add.rectangle(W*0.25, H*0.78, 80, 34, 0x334455).setInteractive({useHandCursor:true}).setDepth(9)
    var _txtAtk = this.add.text(W*0.25, H*0.78, '⚔ 攻击', {fontSize:'12px', color:'#fff'}).setOrigin(0.5).setDepth(10)
    var _btnDef = this.add.rectangle(W*0.5, H*0.78, 80, 34, 0x334455).setInteractive({useHandCursor:true}).setDepth(9)
    var _txtDef = this.add.text(W*0.5, H*0.78, '🛡 防御', {fontSize:'12px', color:'#fff'}).setOrigin(0.5).setDepth(10)
    var _btnSkl = this.add.rectangle(W*0.75, H*0.78, 80, 34, 0x334455).setInteractive({useHandCursor:true}).setDepth(9)
    var _txtSkl = this.add.text(W*0.75, H*0.78, '✨ 技能', {fontSize:'12px', color:'#fff'}).setOrigin(0.5).setDepth(10)

    function updateBars() {
      _eBar.setScale(Math.max(0, _s.eHp / _s.eHpMax), 1)
      _eTxt.setText('HP: ' + Math.max(0, Math.round(_s.eHp)))
      _pBar.setScale(Math.max(0, _s.pHp / 100), 1)
      _pTxt.setText('HP: ' + Math.max(0, Math.round(_s.pHp)))
    }

    function endCombat(win) {
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400, function() {
        _self._done({
          outcome: win ? 'win' : 'lose',
          data: { round: _s.round, playerHp: Math.max(0, Math.round(_s.pHp)), reward: _self._ctx.reward }
        })
      })
    }

    function enemyTurn() {
      _statusTxt.setText('敌人行动中…').setColor(T.enemy)
      var dmg = ${baseAtk} * diff
      if (_s.shield) { dmg *= 0.4; _s.shield = false; _statusTxt.setText('护盾削减伤害！') }
      _s.pHp -= dmg
      updateBars()
      _self.cameras.main.shake(120, 0.015)
      if (_s.pHp <= 0) {
        _statusTxt.setText(${JSON.stringify(loseLine)})
        _self.time.delayedCall(800, function(){ endCombat(false) })
      } else {
        _self.time.delayedCall(600, function(){
          _s.round++
          _s.busy = false
          _statusTxt.setText('回合 ' + _s.round + ' — 你的行动').setColor(T.accent)
          enableBtns(true)
        })
      }
    }

    function enableBtns(on) {
      if (on) { _btnAtk.setInteractive(); _btnDef.setInteractive(); _btnSkl.setInteractive() }
      else { _btnAtk.disableInteractive(); _btnDef.disableInteractive(); _btnSkl.disableInteractive() }
    }

    _btnAtk.on('pointerdown', function() {
      if (_s.busy) return
      _s.busy = true; enableBtns(false)
      var dmg = 18 + Math.floor(Math.random() * 8)
      _s.eHp -= dmg
      updateBars()
      _self.cameras.main.flash(150, 255, 200, 100)
      if (_s.eHp <= 0) {
        _statusTxt.setText(${JSON.stringify(winLine)})
        _self.time.delayedCall(800, function(){ endCombat(true) })
      } else {
        _self.time.delayedCall(500, enemyTurn)
      }
    })

    _btnDef.on('pointerdown', function() {
      if (_s.busy) return
      _s.busy = true; enableBtns(false)
      _s.shield = true
      _statusTxt.setText('你进入防御姿态').setColor('#88ccff')
      _self.time.delayedCall(500, enemyTurn)
    })

    _btnSkl.on('pointerdown', function() {
      if (_s.busy) return
      _s.busy = true; enableBtns(false)
      var dmg = 30 + Math.floor(Math.random() * 15)
      _s.eHp -= dmg
      updateBars()
      _self.cameras.main.flash(200, 100, 200, 255)
      if (_s.eHp <= 0) {
        _statusTxt.setText(${JSON.stringify(winLine)})
        _self.time.delayedCall(800, function(){ endCombat(true) })
      } else {
        _self.time.delayedCall(500, enemyTurn)
      }
    })

    this.cameras.main.fadeIn(350)
  `
}

function buildQteMech(dsl, T, diff) {
  const baseHp = Math.round(80 * (dsl.enemy?.hp || 1))
  const winLine = (dsl.win_line || '完美！').slice(0, 20)
  const loseLine = (dsl.lose_line || '失手…').slice(0, 20)

  return `
    // QTE 状态
    var _s = { hp: 100, score: 0, target: 5, busy: false }
    var _scoreTxt = this.add.text(W/2, H*0.58, '连击: 0 / ' + _s.target, {fontSize:'16px', color:T.accent, fontStyle:'bold'}).setOrigin(0.5).setDepth(8)

    var _qteZone = this.add.rectangle(W/2, H*0.72, 220, 50, 0x222233).setDepth(7)
    var _qteMark = this.add.rectangle(W/2, H*0.72, 40, 46, parseInt(T.accentHex)).setDepth(9).setAlpha(0.9)
    var _qteTarget = this.add.rectangle(W/2 - 90, H*0.72, 44, 44, 0xffffff).setDepth(8).setAlpha(0.3)

    var _self = this
    _qteMark.setData('vx', 3)

    this.tweens.add({targets: _qteTarget, x: W/2 + 90, duration: 1200, yoyo: true, repeat: -1, ease: 'Linear' })

    function hit() {
      var dist = Math.abs(_qteMark.x - _qteTarget.x)
      var ok = dist < 28
      if (ok) {
        _s.score++
        _scoreTxt.setText('连击: ' + _s.score + ' / ' + _s.target)
        _self.cameras.main.flash(100, 100, 255, 100)
        if (_s.score >= _s.target) {
          _self.time.delayedCall(300, function(){ endQte(true) })
        }
      } else {
        _s.hp -= 15
        _self.cameras.main.shake(80, 0.02)
        if (_s.hp <= 0) endQte(false)
      }
    }

    function endQte(win) {
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400, function() {
        _self._done({
          outcome: win ? 'win' : 'lose',
          data: { score: _s.score, playerHp: Math.max(0, Math.round(_s.hp)), reward: _self._ctx.reward }
        })
      })
    }

    this.input.on('pointerdown', function() { if (!_s.busy) hit() })

    // 移动标记
    this.time.addEvent({ delay: 16, loop: true, callback: function() {
      _qteMark.x += _qteMark.getData('vx')
      if (_qteMark.x > W/2 + 100 || _qteMark.x < W/2 - 100) {
        _qteMark.setData('vx', -_qteMark.getData('vx'))
      }
    }})

    this.cameras.main.fadeIn(300)
  `
}

function buildParryMech(dsl, T, diff) {
  const baseAtk = Math.round(12 * (dsl.enemy?.atk || 1))
  const winLine = (dsl.win_line || '弹反成功！').slice(0, 20)
  const loseLine = (dsl.lose_line || '被击中…').slice(0, 20)

  return `
    // 弹反状态
    var _s = { hp: 100, enemyHp: ${baseAtk * 8}, count: 0, max: 6, attacking: false, canParry: false }
    var _statusTxt = this.add.text(W/2, H*0.58, '等待敌人攻击…', {fontSize:'14px', color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _enemyTxt = this.add.text(W/2, H*0.52, '敌人 HP: ' + _s.enemyHp, {fontSize:'11px', color:T.enemy}).setOrigin(0.5).setDepth(8)
    var _playerTxt = this.add.text(W/2, H*0.9, 'HP: ' + _s.hp, {fontSize:'11px', color:T.accent}).setOrigin(0.5).setDepth(8)

    var _self = this
    var _enemy = this.add.rectangle(W/2, H*0.28, 50, 60, parseInt(T.accentHex)).setDepth(5)
    var _hitZone = this.add.rectangle(W/2, H*0.75, 120, 50, 0x223344).setInteractive().setDepth(8)
    var _hitTxt = this.add.text(W/2, H*0.75, '点击弹反', {fontSize:'12px', color:'#fff'}).setOrigin(0.5).setDepth(9)

    function enemyAttack() {
      if (_s.count >= _s.max) { endParry(true); return }
      _s.attacking = true
      _s.canParry = false
      _statusTxt.setText('敌人蓄力中…').setColor(T.enemy)
      _self.tweens.add({targets: _enemy, scaleX: 1.3, duration: 400, yoyo: false, onComplete: function() {
        _statusTxt.setText('点击弹反！').setColor('#ffaa00')
        _s.canParry = true
        _hitZone.setFillStyle(parseInt(T.accentHex), 0.4)
        _self.time.delayedCall(350, function() {
          if (_s.canParry) {
            _s.hp -= ${baseAtk}
            _statusTxt.setText('被击中！').setColor(T.enemy)
            _self.cameras.main.shake(100, 0.02)
            _playerTxt.setText('HP: ' + Math.max(0, _s.hp))
            if (_s.hp <= 0) endParry(false)
          }
          _s.attacking = false
          _hitZone.setFillStyle(0x223344)
          _enemy.setScale(1)
          _self.time.delayedCall(600, enemyAttack)
        })
      }})
    }

    _hitZone.on('pointerdown', function() {
      if (!_s.canParry) return
      _s.canParry = false
      _s.count++
      _s.enemyHp -= 20
      _statusTxt.setText('弹反成功！').setColor(T.accent)
      _enemyTxt.setText('敌人 HP: ' + Math.max(0, _s.enemyHp))
      _self.cameras.main.flash(100, 255, 255, 100)
      _self.tweens.add({targets: _enemy, scaleX: 0.7, duration: 80, yoyo: true})
      if (_s.enemyHp <= 0 || _s.count >= _s.max) endParry(true)
    })

    function endParry(win) {
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400, function() {
        _self._done({
          outcome: win ? 'win' : 'lose',
          data: { parries: _s.count, playerHp: Math.max(0, Math.round(_s.hp)), reward: _self._ctx.reward }
        })
      })
    }

    this.time.delayedCall(800, enemyAttack)
    this.cameras.main.fadeIn(300)
  `
}

function buildComboMech(dsl, T, diff) {
  const winLine = (dsl.win_line || '连击终结！').slice(0, 20)

  return `
    // 连击机制
    var _s = { combo: 0, maxCombo: 0, timeLeft: 8000, started: false }
    var _comboTxt = this.add.text(W/2, H*0.55, '连击: 0', {fontSize:'24px', color:T.accent, fontStyle:'bold'}).setOrigin(0.5).setDepth(8)
    var _timerTxt = this.add.text(W/2, H*0.62, '剩余: 8.0s', {fontSize:'12px', color:T.uiText}).setOrigin(0.5).setDepth(8)

    var _btn = this.add.rectangle(W/2, H*0.75, 100, 50, parseInt(T.accentHex)).setInteractive({useHandCursor:true}).setDepth(9)
    var _btnTxt = this.add.text(W/2, H*0.75, '点击！', {fontSize:'16px', color:'#fff', fontStyle:'bold'}).setOrigin(0.5).setDepth(10)

    var _self = this
    var _timer = null

    function startCombo() {
      _s.started = true
      _timer = _self.time.addEvent({
        delay: 8000, callback: function() { endCombo() }
      })
      _self.tweens.add({targets: _btn, scaleX: 0.9, scaleY: 0.9, duration: 80, yoyo: true})
    }

    function endCombo() {
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400, function() {
        _self._done({
          outcome: 'win',
          data: { combo: _s.maxCombo, reward: _self._ctx.reward }
        })
      })
    }

    _btn.on('pointerdown', function() {
      if (!_s.started) startCombo()
      _s.combo++
      _s.maxCombo = Math.max(_s.maxCombo, _s.combo)
      _comboTxt.setText('连击: ' + _s.combo)
      _timerTxt.setText('剩余: ' + (_timer.getRemaining() / 1000).toFixed(1) + 's')
      _self.cameras.main.flash(60, 255, 200, 100)
      _self.tweens.add({targets: _btn, scaleX: 1.1, duration: 40, yoyo: true})
    })

    this.cameras.main.fadeIn(300)
  `
}

function buildSurviveMech(dsl, T, diff) {
  const rounds = dsl.rounds || 8
  const baseAtk = Math.round(10 * (dsl.enemy?.atk || 1))
  const winLine = (dsl.win_line || '成功存活！').slice(0, 20)
  const loseLine = (dsl.lose_line || '倒下…').slice(0, 20)

  return `
    // 生存机制
    var _s = { hp: 100, round: 0, maxRound: ${rounds}, busy: false }
    var _hpTxt = this.add.text(W/2, H*0.88, 'HP: 100', {fontSize:'12px', color:T.accent}).setOrigin(0.5).setDepth(8)
    var _roundTxt = this.add.text(W/2, H*0.58, '回合 0 / ' + _s.maxRound, {fontSize:'16px', color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _statusTxt = this.add.text(W/2, H*0.65, '躲避攻击！', {fontSize:'13px', color:T.enemy}).setOrigin(0.5).setDepth(8)

    var _self = this
    var _dangerZone = null

    function nextRound() {
      _s.round++
      _roundTxt.setText('回合 ' + _s.round + ' / ' + _s.maxRound)
      if (_s.round > _s.maxRound) { endSurvive(true); return }

      // 随机危险区
      var _x = Phaser.Math.Between(60, W - 60)
      var _y = Phaser.Math.Between(H * 0.3, H * 0.7)
      _dangerZone = _self.add.circle(_x, _y, 50, 0xff4400, 0.25).setDepth(7)
      _self.tweens.add({targets: _dangerZone, radius: 80, alpha: 0.5, duration: 600, onComplete: function() {
        // 检测玩家是否在危险区
        var _ptr = _self.input.activePointer
        if (_dangerZone) {
          var _dist = Phaser.Math.Distance.Between(_ptr.x, _ptr.y, _dangerZone.x, _dangerZone.y)
          if (_dist < 80) {
            _s.hp -= ${baseAtk}
            _self.cameras.main.shake(80, 0.02)
            _hpTxt.setText('HP: ' + Math.max(0, Math.round(_s.hp)))
            if (_s.hp <= 0) { endSurvive(false); return }
          }
        }
        _self.time.delayedCall(400, nextRound)
      }})
    }

    function endSurvive(win) {
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400, function() {
        _self._done({
          outcome: win ? 'win' : 'lose',
          data: { rounds: _s.round, playerHp: Math.max(0, Math.round(_s.hp)), reward: _self._ctx.reward }
        })
      })
    }

    this.time.delayedCall(600, nextRound)
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 主函数：DSL → Scene Code
// ─────────────────────────────────────────────────────────

export function dslToSceneCode(dsl, ctx) {
  const theme = THEMES[dsl.theme] || THEMES.cyber
  const arenaCode = ARENA_CODE[dsl.arena] || ARENA_CODE.city
  const enemyShape = ENEMY_SHAPES[dsl.enemy?.shape] || ENEMY_SHAPES.human

  const enemyName = (dsl.enemy?.name || ctx?.enemyHint || '敌人').slice(0, 12)
  const openLine = (dsl.open || ctx?.lastDialogue || '战斗开始！').slice(0, 40)

  let mechCode
  const diff = { easy: 0.7, normal: 1, hard: 1.5 }[ctx?.difficulty] || 1

  switch (dsl.type) {
    case 'qte':
      mechCode = buildQteMech(dsl, theme, diff)
      break
    case 'parry':
      mechCode = buildParryMech(dsl, theme, diff)
      break
    case 'combo':
      mechCode = buildComboMech(dsl, theme, diff)
      break
    case 'survive':
      mechCode = buildSurviveMech(dsl, theme, diff)
      break
    case 'turn':
    default:
      mechCode = buildTurnMech(dsl, theme, diff)
  }

  return `
return class extends Phaser.Scene {
  constructor() {
    super({ key: 'DynamicScene' })
    this._ctx = ctx
    this._done = onComplete
  }
  create() {
    var W = this.scale.width, H = this.scale.height
    var diff = { easy: 0.7, normal: 1, hard: 1.5 }[this._ctx.difficulty] || 1
    var T = ${JSON.stringify(theme)}

    // 背景
    this.add.rectangle(W/2, H/2, W, H, parseInt(T.bg)).setDepth(0)
    // 场地
    ${arenaCode}
    // 敌人
    ${enemyShape}
    // 敌人名
    this.add.text(W/2, H*0.48, ${JSON.stringify(enemyName)}, {fontSize:'13px', color:T.enemy, fontStyle:'bold'}).setOrigin(0.5).setDepth(7)
    // 开场台词
    var _intro = this.add.text(W/2, 20, ${JSON.stringify(openLine)}, {fontSize:'11px', color:T.uiText, wordWrap:{width:W-40}, align:'center'}).setOrigin(0.5).setDepth(8)
    this.tweens.add({targets: _intro, alpha: {from: 1, to: 0.3}, delay: 2500, duration: 1000})

    // 机制
    ${mechCode}
  }
}
  `.trim()
}
