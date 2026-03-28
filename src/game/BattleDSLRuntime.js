/**
 * BattleDSLRuntime.js  v2
 *
 * DSL Schema v2（新增字段标 ★）:
 * {
 *   "type":   "turn"|"qte"|"parry"|"combo"|"survive"|"rhythm"|"puzzle",  ★ +rhythm +puzzle
 *   "theme":  "cyber"|"fantasy"|"wuxia"|"scifi"|"dark",
 *   "arena":  "city"|"ruins"|"dungeon"|"forest"|"void",
 *   "enemy": {
 *     "name": string, "shape": "human"|"beast"|"mech"|"ghost"|"boss",
 *     "hp": number, "atk": number,
 *     "special": null|"shield"|"regen"|"split"|"berserk"
 *   },
 *   "win":    "deplete"|"survive"|"escape",
 *   "rounds": null|number,
 *   "open":   string, "win_line": string, "lose_line": string,
 *   "combo_chain": null|["atk","def","skl","atk"],   ★ 连招序列（turn 模式）
 *   "arena_buff": null|"ranged"|"heavy"|"agile"|"magic"  ★ 场地加成标签
 * }
 */

// ─────────────────────────────────────────────────────────
// 主题配色
// ─────────────────────────────────────────────────────────
const THEMES = {
  cyber:   { bg:'0x050810', grid:'0x001a33', accent:'#00d4ff', accentHex:'0x00d4ff', enemy:'#ff2244', player:'#00aaff', panel:'0x0a1a2a', uiText:'#b0d8f0' },
  fantasy: { bg:'0x120a05', grid:'0x2a1500', accent:'#ffaa33', accentHex:'0xffaa33', enemy:'#cc3322', player:'#ddaa22', panel:'0x1a1005', uiText:'#f0d8aa' },
  wuxia:   { bg:'0x08101a', grid:'0x0a1520', accent:'#44ddcc', accentHex:'0x44ddcc', enemy:'#cc4444', player:'#44aacc', panel:'0x0a1520', uiText:'#cceeee' },
  scifi:   { bg:'0x020a08', grid:'0x051510', accent:'#22ff88', accentHex:'0x22ff88', enemy:'#ff6600', player:'#00ff88', panel:'0x051510', uiText:'#aaffcc' },
  dark:    { bg:'0x050505', grid:'0x0d0d0d', accent:'#aa44ff', accentHex:'0xaa44ff', enemy:'#ff4488', player:'#8844cc', panel:'0x0a050f', uiText:'#ccaaee' },
}

// ─────────────────────────────────────────────────────────
// 场地加成表（arena × arena_buff → 数值倍率）
// ─────────────────────────────────────────────────────────
const ARENA_BUFFS = {
  // arena: { buff标签 → { playerAtkMult, playerDefMult, enemyAtkMult, desc } }
  forest:  {
    ranged:  { playerAtkMult: 1.4, playerDefMult: 1.0, enemyAtkMult: 0.8, desc: '树冠掩护，弓箭手得势' },
    heavy:   { playerAtkMult: 0.7, playerDefMult: 1.2, enemyAtkMult: 1.2, desc: '密林阻碍重甲行动' },
    agile:   { playerAtkMult: 1.2, playerDefMult: 1.1, enemyAtkMult: 0.9, desc: '地形熟悉，身法更快' },
    magic:   { playerAtkMult: 1.0, playerDefMult: 1.0, enemyAtkMult: 1.0, desc: '自然之力持平' },
  },
  dungeon: {
    ranged:  { playerAtkMult: 0.7, playerDefMult: 0.9, enemyAtkMult: 1.1, desc: '狭窄空间，弓箭失效' },
    heavy:   { playerAtkMult: 1.3, playerDefMult: 1.3, enemyAtkMult: 0.9, desc: '地牢压制，重甲无惧' },
    agile:   { playerAtkMult: 1.1, playerDefMult: 0.9, enemyAtkMult: 1.2, desc: '低矮通道，闪避受限' },
    magic:   { playerAtkMult: 1.3, playerDefMult: 1.0, enemyAtkMult: 1.1, desc: '石壁聚能，魔力回响' },
  },
  city:    {
    ranged:  { playerAtkMult: 1.2, playerDefMult: 1.0, enemyAtkMult: 0.9, desc: '高楼掩护，远程占优' },
    heavy:   { playerAtkMult: 1.0, playerDefMult: 1.1, enemyAtkMult: 1.0, desc: '街道平坦，各自发挥' },
    agile:   { playerAtkMult: 1.3, playerDefMult: 1.2, enemyAtkMult: 0.8, desc: '小巷穿梭，灵活占尽' },
    magic:   { playerAtkMult: 0.9, playerDefMult: 1.0, enemyAtkMult: 1.1, desc: '城市干扰，法力涣散' },
  },
  ruins:   {
    ranged:  { playerAtkMult: 1.1, playerDefMult: 1.0, enemyAtkMult: 1.0, desc: '废墟掩体，互有掩护' },
    heavy:   { playerAtkMult: 1.2, playerDefMult: 0.9, enemyAtkMult: 1.1, desc: '碎石妨碍，重甲磕碰' },
    agile:   { playerAtkMult: 1.0, playerDefMult: 1.0, enemyAtkMult: 1.0, desc: '废墟中平分秋色' },
    magic:   { playerAtkMult: 1.4, playerDefMult: 0.8, enemyAtkMult: 1.2, desc: '古代遗迹，魔力汹涌' },
  },
  void:    {
    ranged:  { playerAtkMult: 1.0, playerDefMult: 1.0, enemyAtkMult: 1.0, desc: '虚空中距离无意义' },
    heavy:   { playerAtkMult: 0.8, playerDefMult: 1.4, enemyAtkMult: 1.2, desc: '虚空重力，行动迟缓' },
    agile:   { playerAtkMult: 1.4, playerDefMult: 0.8, enemyAtkMult: 0.8, desc: '虚空失重，轻盈者得天独厚' },
    magic:   { playerAtkMult: 1.5, playerDefMult: 1.0, enemyAtkMult: 1.5, desc: '纯粹魔力场，双刃剑' },
  },
}

function getArenaBuff(arena, buffTag) {
  if (!buffTag || buffTag === 'none') return null
  return ARENA_BUFFS[arena]?.[buffTag] || null
}

// ─────────────────────────────────────────────────────────
// 场地背景
// ─────────────────────────────────────────────────────────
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

// ─────────────────────────────────────────────────────────
// 敌人形态
// ─────────────────────────────────────────────────────────
const ENEMY_SHAPES = {
  human: `
    var _body=this.add.graphics().setDepth(5)
    _body.fillStyle(parseInt(T.accentHex),0.9)
    _body.fillCircle(0,-38,14); _body.fillRect(-10,-30,20,34)
    _body.fillRect(-18,-28,8,28); _body.fillRect(10,-28,8,28)
    _body.fillRect(-12,4,10,30); _body.fillRect(2,4,10,30)
    var _enemyObj=this.add.container(W/2,H*0.28,[_body]).setDepth(5)
  `,
  beast: `
    var _bg=this.add.graphics().setDepth(5)
    _bg.fillStyle(0xaa3322,0.9)
    _bg.fillEllipse(0,0,50,30); _bg.fillCircle(28,-8,18)
    _bg.fillTriangle(38,-20,50,-30,42,-12)
    _bg.fillRect(-28,10,10,22); _bg.fillRect(15,10,10,22)
    var _enemyObj=this.add.container(W/2,H*0.3,[_bg]).setDepth(5)
    this.tweens.add({targets:_enemyObj,y:H*0.3-5,duration:600,yoyo:true,repeat:-1,ease:'Sine'})
  `,
  mech: `
    var _mg=this.add.graphics().setDepth(5)
    _mg.fillStyle(0x445566,0.95)
    _mg.fillRect(-22,-40,44,36); _mg.fillRect(-28,-36,8,28); _mg.fillRect(20,-36,8,28)
    _mg.fillRect(-14,-4,28,24); _mg.fillRect(-16,20,12,20); _mg.fillRect(4,20,12,20)
    _mg.fillStyle(parseInt(T.accentHex),1); _mg.fillRect(-8,-32,16,6)
    var _enemyObj=this.add.container(W/2,H*0.28,[_mg]).setDepth(5)
  `,
  ghost: `
    var _gg=this.add.graphics().setDepth(5)
    _gg.fillStyle(0xaaaaff,0.55)
    _gg.fillEllipse(0,-20,36,50); _gg.fillRect(-18,8,36,20)
    _gg.fillCircle(-10,-22,5); _gg.fillCircle(10,-22,5)
    var _enemyObj=this.add.container(W/2,H*0.28,[_gg]).setDepth(5)
    this.tweens.add({targets:_enemyObj,y:{from:H*0.28-8,to:H*0.28+8},duration:1400,yoyo:true,repeat:-1,ease:'Sine'})
  `,
  boss: `
    var _boss=this.add.graphics().setDepth(5)
    _boss.fillStyle(parseInt(T.accentHex),0.15); _boss.fillCircle(0,0,55)
    _boss.fillStyle(0x220011,0.95)
    _boss.fillRect(-30,-50,60,70); _boss.fillCircle(0,-60,24)
    _boss.fillRect(-46,-42,16,50); _boss.fillRect(30,-42,16,50)
    _boss.fillRect(-20,20,16,32); _boss.fillRect(4,20,16,32)
    _boss.fillStyle(parseInt(T.accentHex),1); _boss.fillCircle(0,-58,8)
    var _enemyObj=this.add.container(W/2,H*0.25,[_boss]).setDepth(5)
  `,
}

// ─────────────────────────────────────────────────────────
// 机制：回合制（含连招系统 + 场地加成）
// ─────────────────────────────────────────────────────────
function buildTurnMech(dsl, T, diff) {
  const baseHp  = Math.round(100 * (dsl.enemy?.hp || 1))
  const baseAtk = Math.round(12  * (dsl.enemy?.atk || 1))
  const special  = dsl.enemy?.special || 'none'
  const winLine  = (dsl.win_line  || '胜利！').slice(0, 20)
  const loseLine = (dsl.lose_line || '失败…').slice(0, 20)

  // 场地加成
  const buff = getArenaBuff(dsl.arena, dsl.arena_buff)
  const pAtkMult = buff ? buff.playerAtkMult : 1
  const pDefMult = buff ? buff.playerDefMult : 1
  const eAtkMult = buff ? buff.enemyAtkMult  : 1
  const buffDesc = buff ? buff.desc : ''

  // 连招序列
  const chain = Array.isArray(dsl.combo_chain) && dsl.combo_chain.length >= 2
    ? dsl.combo_chain : null
  const chainJson = JSON.stringify(chain || [])

  return `
    var _s = {
      pHp:100, eHp:${baseHp}*diff, eHpMax:${baseHp}*diff,
      round:1, busy:false, shield:${special === 'shield'},
      combo:0, lastActions:[], chain:${chainJson}
    }

    // 场地加成提示
    ${buff ? `this.add.text(W/2,H*0.04,${JSON.stringify('📍'+buffDesc)},{fontSize:'10px',color:T.accent,alpha:0.7}).setOrigin(0.5).setDepth(8)` : ''}

    // 血条
    this.add.rectangle(W/2,H*0.56,W*0.6,8,0x333333).setDepth(7)
    var _eBar=this.add.rectangle(W*0.2,H*0.56,W*0.6,8,parseInt(T.accentHex)).setOrigin(0,0.5).setDepth(8)
    var _eTxt=this.add.text(W/2,H*0.6,'HP: '+Math.round(_s.eHp),{fontSize:'10px',color:T.uiText}).setOrigin(0.5).setDepth(8)
    this.add.rectangle(W/2,H*0.92,W*0.6,8,0x333333).setDepth(7)
    var _pBar=this.add.rectangle(W*0.2,H*0.92,W*0.6,8,0x4488ff).setOrigin(0,0.5).setDepth(8)
    var _pTxt=this.add.text(W/2,H*0.96,'HP: 100',{fontSize:'10px',color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _statusTxt=this.add.text(W/2,H*0.68,'回合 1',{fontSize:'13px',color:T.accent}).setOrigin(0.5).setDepth(8)

    // 连击进度
    var _comboTxt=this.add.text(W/2,H*0.63,'',{fontSize:'11px',color:'#ffdd44'}).setOrigin(0.5).setDepth(8)

    var _self=this
    var _btnAtk=this.add.rectangle(W*0.22,H*0.78,76,34,0x334455).setInteractive({useHandCursor:true}).setDepth(9)
    this.add.text(W*0.22,H*0.78,'⚔ 攻击',{fontSize:'12px',color:'#fff'}).setOrigin(0.5).setDepth(10)
    var _btnDef=this.add.rectangle(W*0.5,H*0.78,76,34,0x334455).setInteractive({useHandCursor:true}).setDepth(9)
    this.add.text(W*0.5,H*0.78,'🛡 防御',{fontSize:'12px',color:'#fff'}).setOrigin(0.5).setDepth(10)
    var _btnSkl=this.add.rectangle(W*0.78,H*0.78,76,34,0x334455).setInteractive({useHandCursor:true}).setDepth(9)
    this.add.text(W*0.78,H*0.78,'✨ 技能',{fontSize:'12px',color:'#fff'}).setOrigin(0.5).setDepth(10)

    function updateBars(){
      _eBar.setScale(Math.max(0,_s.eHp/_s.eHpMax),1)
      _eTxt.setText('HP: '+Math.max(0,Math.round(_s.eHp)))
      _pBar.setScale(Math.max(0,_s.pHp/100),1)
      _pTxt.setText('HP: '+Math.max(0,Math.round(_s.pHp)))
    }
    function endCombat(win){
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){
        _self._done({outcome:win?'win':'lose',data:{round:_s.round,playerHp:Math.max(0,Math.round(_s.pHp)),reward:_self._ctx.reward,maxCombo:_s.combo}})
      })
    }
    function checkComboChain(action){
      if(!_s.chain||_s.chain.length===0) return false
      _s.lastActions.push(action)
      if(_s.lastActions.length>_s.chain.length) _s.lastActions.shift()
      if(_s.lastActions.join(',')===_s.chain.join(',')){
        _s.lastActions=[]
        return true
      }
      return false
    }
    function enemyTurn(){
      _statusTxt.setText('敌人行动中…').setColor(T.enemy)
      var dmg=Math.round(${baseAtk}*diff*${eAtkMult})
      if(_s.shield){dmg=Math.round(dmg*(1/${pDefMult})*0.35);_s.shield=false;_statusTxt.setText('护盾削减伤害！')}
      _s.pHp-=dmg; updateBars()
      _self.cameras.main.shake(120,0.015)
      if(_s.pHp<=0){
        _statusTxt.setText(${JSON.stringify(loseLine)})
        _self.time.delayedCall(800,function(){endCombat(false)})
      } else {
        _self.time.delayedCall(600,function(){_s.round++;_s.busy=false;_statusTxt.setText('回合 '+_s.round).setColor(T.accent);enableBtns(true)})
      }
    }
    function enableBtns(on){
      if(on){_btnAtk.setInteractive();_btnDef.setInteractive();_btnSkl.setInteractive()}
      else{_btnAtk.disableInteractive();_btnDef.disableInteractive();_btnSkl.disableInteractive()}
    }
    function doAttack(baseDmg,action){
      if(_s.busy)return
      _s.busy=true; enableBtns(false)
      var dmg=Math.round(baseDmg*${pAtkMult}*(1+_s.combo*0.05))
      _s.eHp-=dmg; updateBars()
      _s.combo++
      var isChain=checkComboChain(action)
      if(isChain){
        _s.eHp-=Math.round(baseDmg*${pAtkMult}*1.5)
        updateBars()
        _comboTxt.setText('💥 连招触发！+' + Math.round(baseDmg*${pAtkMult}*1.5) + ' 追加伤害').setColor('#ffdd00')
        _self.cameras.main.flash(200,255,220,0)
      } else {
        _comboTxt.setText('连击 ×' + _s.combo).setColor('#ffdd44')
      }
      _self.cameras.main.flash(150,255,200,100)
      if(_s.eHp<=0){
        _statusTxt.setText(${JSON.stringify(winLine)})
        _self.time.delayedCall(800,function(){endCombat(true)})
      } else {
        _self.time.delayedCall(500,enemyTurn)
      }
    }
    _btnAtk.on('pointerdown',function(){doAttack(18+Math.floor(Math.random()*8),'atk')})
    _btnDef.on('pointerdown',function(){
      if(_s.busy)return
      _s.busy=true; enableBtns(false)
      _s.shield=true; _s.combo=0; _comboTxt.setText('')
      _statusTxt.setText('防御姿态').setColor('#88ccff')
      _self.time.delayedCall(500,enemyTurn)
    })
    _btnSkl.on('pointerdown',function(){doAttack(30+Math.floor(Math.random()*15),'skl')})
    this.cameras.main.fadeIn(350)
  `
}

// ─────────────────────────────────────────────────────────
// 机制：QTE
// ─────────────────────────────────────────────────────────
function buildQteMech(dsl, T, diff) {
  const winLine  = (dsl.win_line  || '完美！').slice(0, 20)
  const loseLine = (dsl.lose_line || '失手…').slice(0, 20)
  return `
    var _s={hp:100,score:0,target:5,busy:false}
    var _scoreTxt=this.add.text(W/2,H*0.58,'连击: 0 / '+_s.target,{fontSize:'16px',color:T.accent,fontStyle:'bold'}).setOrigin(0.5).setDepth(8)
    var _qteZone=this.add.rectangle(W/2,H*0.72,220,50,0x222233).setDepth(7)
    var _qteMark=this.add.rectangle(W/2,H*0.72,40,46,parseInt(T.accentHex)).setDepth(9).setAlpha(0.9)
    var _qteTarget=this.add.rectangle(W/2-90,H*0.72,44,44,0xffffff).setDepth(8).setAlpha(0.3)
    var _self=this
    _qteMark.setData('vx',3)
    this.tweens.add({targets:_qteTarget,x:W/2+90,duration:1200,yoyo:true,repeat:-1,ease:'Linear'})
    function hit(){
      var dist=Math.abs(_qteMark.x-_qteTarget.x)
      if(dist<28){
        _s.score++;_scoreTxt.setText('连击: '+_s.score+' / '+_s.target)
        _self.cameras.main.flash(100,100,255,100)
        if(_s.score>=_s.target){_self.time.delayedCall(300,function(){endQte(true)})}
      } else {
        _s.hp-=15;_self.cameras.main.shake(80,0.02)
        if(_s.hp<=0)endQte(false)
      }
    }
    function endQte(win){
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){_self._done({outcome:win?'win':'lose',data:{score:_s.score,playerHp:Math.max(0,_s.hp),reward:_self._ctx.reward}})})
    }
    this.input.on('pointerdown',function(){if(!_s.busy)hit()})
    this.time.addEvent({delay:16,loop:true,callback:function(){
      _qteMark.x+=_qteMark.getData('vx')
      if(_qteMark.x>W/2+100||_qteMark.x<W/2-100)_qteMark.setData('vx',-_qteMark.getData('vx'))
    }})
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 机制：弹反
// ─────────────────────────────────────────────────────────
function buildParryMech(dsl, T, diff) {
  const baseAtk  = Math.round(12 * (dsl.enemy?.atk || 1))
  const buff      = getArenaBuff(dsl.arena, dsl.arena_buff)
  const eAtkMult  = buff ? buff.enemyAtkMult : 1
  const winLine  = (dsl.win_line  || '弹反成功！').slice(0, 20)
  const loseLine = (dsl.lose_line || '被击中…').slice(0, 20)
  return `
    var _s={hp:100,enemyHp:${baseAtk*8},count:0,max:6,attacking:false,canParry:false}
    var _statusTxt=this.add.text(W/2,H*0.58,'等待敌人攻击…',{fontSize:'14px',color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _enemyTxt=this.add.text(W/2,H*0.52,'敌人 HP: '+_s.enemyHp,{fontSize:'11px',color:T.enemy}).setOrigin(0.5).setDepth(8)
    var _playerTxt=this.add.text(W/2,H*0.9,'HP: '+_s.hp,{fontSize:'11px',color:T.accent}).setOrigin(0.5).setDepth(8)
    var _self=this
    var _enemy=this.add.rectangle(W/2,H*0.28,50,60,parseInt(T.accentHex)).setDepth(5)
    var _hitZone=this.add.rectangle(W/2,H*0.75,120,50,0x223344).setInteractive().setDepth(8)
    this.add.text(W/2,H*0.75,'点击弹反',{fontSize:'12px',color:'#fff'}).setOrigin(0.5).setDepth(9)
    function enemyAttack(){
      if(_s.count>=_s.max){endParry(true);return}
      _s.attacking=true;_s.canParry=false
      _statusTxt.setText('敌人蓄力中…').setColor(T.enemy)
      _self.tweens.add({targets:_enemy,scaleX:1.3,duration:400,yoyo:false,onComplete:function(){
        _statusTxt.setText('点击弹反！').setColor('#ffaa00')
        _s.canParry=true;_hitZone.setFillStyle(parseInt(T.accentHex),0.4)
        _self.time.delayedCall(350,function(){
          if(_s.canParry){
            _s.hp-=Math.round(${baseAtk}*diff*${eAtkMult})
            _statusTxt.setText('被击中！').setColor(T.enemy)
            _self.cameras.main.shake(100,0.02)
            _playerTxt.setText('HP: '+Math.max(0,_s.hp))
            if(_s.hp<=0)endParry(false)
          }
          _s.attacking=false;_hitZone.setFillStyle(0x223344);_enemy.setScale(1)
          _self.time.delayedCall(600,enemyAttack)
        })
      }})
    }
    _hitZone.on('pointerdown',function(){
      if(!_s.canParry)return
      _s.canParry=false;_s.count++;_s.enemyHp-=20
      _statusTxt.setText('弹反成功！').setColor(T.accent)
      _enemyTxt.setText('敌人 HP: '+Math.max(0,_s.enemyHp))
      _self.cameras.main.flash(100,255,255,100)
      _self.tweens.add({targets:_enemy,scaleX:0.7,duration:80,yoyo:true})
      if(_s.enemyHp<=0||_s.count>=_s.max)endParry(true)
    })
    function endParry(win){
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){_self._done({outcome:win?'win':'lose',data:{parries:_s.count,playerHp:Math.max(0,Math.round(_s.hp)),reward:_self._ctx.reward}})})
    }
    this.time.delayedCall(800,enemyAttack)
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 机制：连击（combo）
// ─────────────────────────────────────────────────────────
function buildComboMech(dsl, T, diff) {
  return `
    var _s={combo:0,maxCombo:0,timeLeft:8000,started:false}
    var _comboTxt=this.add.text(W/2,H*0.55,'连击: 0',{fontSize:'24px',color:T.accent,fontStyle:'bold'}).setOrigin(0.5).setDepth(8)
    var _timerTxt=this.add.text(W/2,H*0.62,'剩余: 8.0s',{fontSize:'12px',color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _btn=this.add.rectangle(W/2,H*0.75,100,50,parseInt(T.accentHex)).setInteractive({useHandCursor:true}).setDepth(9)
    this.add.text(W/2,H*0.75,'点击！',{fontSize:'16px',color:'#fff',fontStyle:'bold'}).setOrigin(0.5).setDepth(10)
    var _self=this,_timer=null
    function startCombo(){_s.started=true;_timer=_self.time.addEvent({delay:8000,callback:function(){endCombo()}})}
    function endCombo(){
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){_self._done({outcome:'win',data:{combo:_s.maxCombo,reward:_self._ctx.reward}})})
    }
    _btn.on('pointerdown',function(){
      if(!_s.started)startCombo()
      _s.combo++;_s.maxCombo=Math.max(_s.maxCombo,_s.combo)
      _comboTxt.setText('连击: '+_s.combo)
      _timerTxt.setText('剩余: '+(_timer.getRemaining()/1000).toFixed(1)+'s')
      _self.cameras.main.flash(60,255,200,100)
      _self.tweens.add({targets:_btn,scaleX:1.1,duration:40,yoyo:true})
    })
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 机制：生存（survive）
// ─────────────────────────────────────────────────────────
function buildSurviveMech(dsl, T, diff) {
  const rounds   = dsl.rounds || 8
  const baseAtk  = Math.round(10 * (dsl.enemy?.atk || 1))
  const buff      = getArenaBuff(dsl.arena, dsl.arena_buff)
  const eAtkMult  = buff ? buff.enemyAtkMult : 1
  const winLine  = (dsl.win_line  || '成功存活！').slice(0, 20)
  const loseLine = (dsl.lose_line || '倒下…').slice(0, 20)
  return `
    var _s={hp:100,round:0,maxRound:${rounds},busy:false}
    var _hpTxt=this.add.text(W/2,H*0.88,'HP: 100',{fontSize:'12px',color:T.accent}).setOrigin(0.5).setDepth(8)
    var _roundTxt=this.add.text(W/2,H*0.58,'回合 0 / '+_s.maxRound,{fontSize:'16px',color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _statusTxt=this.add.text(W/2,H*0.65,'躲避攻击！',{fontSize:'13px',color:T.enemy}).setOrigin(0.5).setDepth(8)
    var _self=this,_dangerZone=null
    function nextRound(){
      _s.round++;_roundTxt.setText('回合 '+_s.round+' / '+_s.maxRound)
      if(_s.round>_s.maxRound){endSurvive(true);return}
      var _x=Phaser.Math.Between(60,W-60),_y=Phaser.Math.Between(H*0.3,H*0.7)
      _dangerZone=_self.add.circle(_x,_y,50,0xff4400,0.25).setDepth(7)
      _self.tweens.add({targets:_dangerZone,radius:80,alpha:0.5,duration:600,onComplete:function(){
        var _ptr=_self.input.activePointer
        if(_dangerZone){
          var _dist=Phaser.Math.Distance.Between(_ptr.x,_ptr.y,_dangerZone.x,_dangerZone.y)
          if(_dist<80){
            _s.hp-=Math.round(${baseAtk}*diff*${eAtkMult})
            _self.cameras.main.shake(80,0.02)
            _hpTxt.setText('HP: '+Math.max(0,Math.round(_s.hp)))
            if(_s.hp<=0){endSurvive(false);return}
          }
        }
        _self.time.delayedCall(400,nextRound)
      }})
    }
    function endSurvive(win){
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){_self._done({outcome:win?'win':'lose',data:{rounds:_s.round,playerHp:Math.max(0,Math.round(_s.hp)),reward:_self._ctx.reward}})})
    }
    this.time.delayedCall(600,nextRound)
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 机制：节奏音游（rhythm）★ 新增
// 落下的节拍圆圈 → 到达判定线时点击
// ─────────────────────────────────────────────────────────
function buildRhythmMech(dsl, T, diff) {
  const totalBeats = Math.round(12 * (dsl.enemy?.hp || 1))
  const speed      = Math.round(2200 / diff) // 速度受难度影响
  const winLine    = (dsl.win_line  || '完美节奏！').slice(0, 20)
  const loseLine   = (dsl.lose_line || '失去节奏…').slice(0, 20)

  return `
    // 节奏战斗
    var _s={score:0,miss:0,maxMiss:4,total:${totalBeats},done:false}
    var _scoreTxt=this.add.text(W/2,H*0.1,'节拍: 0 / '+_s.total,{fontSize:'15px',color:T.accent,fontStyle:'bold'}).setOrigin(0.5).setDepth(8)
    var _missTxt=this.add.text(W/2,H*0.15,'失误: 0 / '+_s.maxMiss,{fontSize:'11px',color:T.enemy}).setOrigin(0.5).setDepth(8)
    // 判定线（底部）
    var _line=this.add.rectangle(W/2,H*0.8,W*0.8,3,parseInt(T.accentHex)).setAlpha(0.6).setDepth(6)
    // 判定区高亮
    var _hitZone=this.add.rectangle(W/2,H*0.8,W*0.8,32,parseInt(T.accentHex)).setAlpha(0.08).setDepth(5)
    var _self=this
    var _beats=[]
    var _beatCount=0
    // 4条轨道
    var _lanes=[W*0.25,W*0.42,W*0.58,W*0.75]
    var _laneHighlight=[]
    _lanes.forEach(function(lx,i){
      var _lb=_self.add.rectangle(lx,H*0.8,18,36,parseInt(T.accentHex)).setAlpha(0.12).setDepth(6)
      _laneHighlight.push(_lb)
    })
    function spawnBeat(){
      if(_s.done)return
      if(_beatCount>=_s.total)return
      _beatCount++
      var li=Math.floor(Math.random()*_lanes.length)
      var lx=_lanes[li]
      var _c=_self.add.circle(lx,H*0.1,14,parseInt(T.accentHex)).setDepth(8)
      _c.setData('lane',li)
      _c.setData('hit',false)
      _beats.push(_c)
      // 节拍圈动画下落
      _self.tweens.add({
        targets:_c, y:H*0.8, duration:${speed},
        onComplete:function(){
          if(!_c.getData('hit')){
            // 超过判定线 → 失误
            _s.miss++
            _missTxt.setText('失误: '+_s.miss+' / '+_s.maxMiss).setColor('#ff4444')
            _self.cameras.main.shake(60,0.01)
            _c.destroy()
            _beats.splice(_beats.indexOf(_c),1)
            if(_s.miss>=_s.maxMiss){ endRhythm(false); return }
          }
          checkEnd()
        }
      })
    }
    function checkHit(ptr){
      if(_s.done)return
      for(var i=_beats.length-1;i>=0;i--){
        var _b=_beats[i]
        if(_b.getData('hit'))continue
        var dy=Math.abs(_b.y-H*0.8)
        var dx=Math.abs(_b.x-ptr.x)
        if(dy<28&&dx<30){
          _b.setData('hit',true)
          var qual=dy<10?'PERFECT':dy<20?'GOOD':'OK'
          var col=dy<10?'#00ffcc':dy<20?'#ffdd00':'#aaaaaa'
          var _qt=_self.add.text(_b.x,_b.y-20,qual,{fontSize:'13px',color:col,fontStyle:'bold'}).setOrigin(0.5).setDepth(10)
          _self.tweens.add({targets:_qt,y:_b.y-50,alpha:0,duration:500,onComplete:function(){_qt.destroy()}})
          _laneHighlight[_beats.indexOf(_b)<0?0:_b.getData('lane')].setAlpha(0.35)
          _self.time.delayedCall(100,function(){_laneHighlight.forEach(function(l){l.setAlpha(0.12)})})
          _b.destroy();_beats.splice(i,1)
          _s.score++
          _scoreTxt.setText('节拍: '+_s.score+' / '+_s.total)
          _self.cameras.main.flash(50,100,255,200)
          checkEnd()
          return
        }
      }
    }
    function checkEnd(){
      if(_s.score>=_s.total)endRhythm(true)
    }
    function endRhythm(win){
      if(_s.done)return;_s.done=true
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){
        _self._done({outcome:win?'win':'lose',data:{score:_s.score,miss:_s.miss,reward:_self._ctx.reward}})
      })
    }
    this.input.on('pointerdown',function(ptr){ checkHit(ptr) })
    // 间隔生成节拍
    var _beatInterval=Math.round(${speed}*0.55)
    this.time.addEvent({delay:_beatInterval,repeat:${totalBeats}-1,callback:spawnBeat})
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 机制：解谜（puzzle）★ 新增
// 3×3 数字滑块，打乱后还原
// ─────────────────────────────────────────────────────────
function buildPuzzleMech(dsl, T, diff) {
  // 难度决定打乱程度：easy=8步, normal=15步, hard=25步
  const shuffleSteps = Math.round(15 * diff)
  const winLine  = (dsl.win_line  || '谜题解开！').slice(0, 20)
  const loseLine = (dsl.lose_line || '时间耗尽…').slice(0, 20)
  const timeLimit = Math.round(60 / diff) // 秒

  return `
    // 解谜战斗：3×3 滑块
    var _COLS=3,_ROWS=3,_N=_COLS*_ROWS
    var _CELL=Math.min(Math.floor(W*0.22),70)
    var _GAP=4
    var _OX=W/2-(_COLS*(_CELL+_GAP))/2, _OY=H*0.22
    var _tiles=[] // { val, obj, xi, yi }
    var _blank={xi:_COLS-1,yi:_ROWS-1}
    var _moves=0,_solved=false
    var _timeLeft=${timeLimit}
    var _movesTxt=this.add.text(W/2,H*0.07,'步数: 0',{fontSize:'13px',color:T.accent}).setOrigin(0.5).setDepth(8)
    var _timeTxt=this.add.text(W/2,H*0.12,'剩余: ${timeLimit}s',{fontSize:'12px',color:T.uiText}).setOrigin(0.5).setDepth(8)
    var _self=this
    function cellX(xi){return _OX+xi*(_CELL+_GAP)+_CELL/2}
    function cellY(yi){return _OY+yi*(_CELL+_GAP)+_CELL/2}
    // 初始化有序状态
    for(var _i=0;_i<_N-1;_i++){
      var _xi=_i%_COLS,_yi=Math.floor(_i/_COLS)
      var _rect=_self.add.rectangle(cellX(_xi),cellY(_yi),_CELL,_CELL,parseInt(T.accentHex),0.85).setInteractive({useHandCursor:true}).setDepth(7)
      var _txt=_self.add.text(cellX(_xi),cellY(_yi),String(_i+1),{fontSize:'20px',color:'#fff',fontStyle:'bold'}).setOrigin(0.5).setDepth(8)
      _tiles.push({val:_i+1,rect:_rect,txt:_txt,xi:_xi,yi:_yi})
    }
    // 打乱：随机合法移动
    var _dirs=[[-1,0],[1,0],[0,-1],[0,1]]
    for(var _s2=0;_s2<${shuffleSteps};_s2++){
      var _valid=[]
      _dirs.forEach(function(d){
        var _nx=_blank.xi+d[0],_ny=_blank.yi+d[1]
        if(_nx>=0&&_nx<_COLS&&_ny>=0&&_ny<_ROWS)_valid.push({xi:_nx,yi:_ny})
      })
      var _pick=_valid[Math.floor(Math.random()*_valid.length)]
      var _t=_tiles.find(function(t){return t.xi===_pick.xi&&t.yi===_pick.yi})
      if(_t){
        var _ox=_t.xi,_oy=_t.yi
        _t.xi=_blank.xi;_t.yi=_blank.yi
        _blank.xi=_ox;_blank.yi=_oy
        _t.rect.setPosition(cellX(_t.xi),cellY(_t.yi))
        _t.txt.setPosition(cellX(_t.xi),cellY(_t.yi))
      }
    }
    function tryMove(t){
      if(_solved)return
      var _dx=Math.abs(t.xi-_blank.xi),_dy=Math.abs(t.yi-_blank.yi)
      if(_dx+_dy!==1)return
      var _ox=t.xi,_oy=t.yi
      t.xi=_blank.xi;t.yi=_blank.yi
      _blank.xi=_ox;_blank.yi=_oy
      _self.tweens.add({targets:[t.rect,t.txt],x:cellX(t.xi),y:cellY(t.yi),duration:80})
      _moves++;_movesTxt.setText('步数: '+_moves)
      checkSolved()
    }
    function checkSolved(){
      var _ok=_tiles.every(function(t){return t.val-1===t.yi*_COLS+t.xi})
      if(_ok){
        _solved=true
        _self.cameras.main.flash(300,100,255,100)
        _self.time.delayedCall(500,function(){endPuzzle(true)})
      }
    }
    _tiles.forEach(function(t){
      t.rect.on('pointerdown',function(){tryMove(t)})
      t.rect.on('pointerover',function(){t.rect.setAlpha(0.7)})
      t.rect.on('pointerout',function(){t.rect.setAlpha(0.85)})
    })
    function endPuzzle(win){
      _self.cameras.main.fadeOut(400)
      _self.time.delayedCall(400,function(){
        _self._done({outcome:win?'win':'lose',data:{moves:_moves,timeLeft:_timeLeft,reward:_self._ctx.reward}})
      })
    }
    // 倒计时
    this.time.addEvent({delay:1000,repeat:${timeLimit}-1,callback:function(){
      _timeLeft--;_timeTxt.setText('剩余: '+_timeLeft+'s')
      if(_timeLeft<=0&&!_solved)endPuzzle(false)
    }})
    this.cameras.main.fadeIn(300)
  `
}

// ─────────────────────────────────────────────────────────
// 主函数：DSL → Scene Code
// ─────────────────────────────────────────────────────────

export function dslToSceneCode(dsl, ctx) {
  const theme     = THEMES[dsl.theme] || THEMES.cyber
  const arenaCode = ARENA_CODE[dsl.arena] || ARENA_CODE.city
  const enemyShape = ENEMY_SHAPES[dsl.enemy?.shape] || ENEMY_SHAPES.human

  const enemyName = (dsl.enemy?.name || ctx?.enemyHint || '敌人').slice(0, 12)
  const openLine  = (dsl.open || ctx?.lastDialogue || '战斗开始！').slice(0, 40)

  const diff = { easy: 0.7, normal: 1, hard: 1.5 }[ctx?.difficulty] || 1

  // 场地加成注入
  const buff = getArenaBuff(dsl.arena, dsl.arena_buff)
  const buffNotice = buff
    ? `this.add.text(W*0.01,H*0.01,${JSON.stringify('📍'+buff.desc)},{fontSize:'9px',color:T.accent,alpha:0.55}).setDepth(8)`
    : ''

  let mechCode
  switch (dsl.type) {
    case 'qte':     mechCode = buildQteMech(dsl, theme, diff);    break
    case 'parry':   mechCode = buildParryMech(dsl, theme, diff);  break
    case 'combo':   mechCode = buildComboMech(dsl, theme, diff);  break
    case 'survive': mechCode = buildSurviveMech(dsl, theme, diff);break
    case 'rhythm':  mechCode = buildRhythmMech(dsl, theme, diff); break
    case 'puzzle':  mechCode = buildPuzzleMech(dsl, theme, diff); break
    case 'turn':
    default:        mechCode = buildTurnMech(dsl, theme, diff);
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
    var diff = { easy:0.7, normal:1, hard:1.5 }[this._ctx.difficulty] || 1
    var T = ${JSON.stringify(theme)}
    // 背景
    this.add.rectangle(W/2,H/2,W,H,parseInt(T.bg)).setDepth(0)
    // 场地
    ${arenaCode}
    // 敌人
    ${enemyShape}
    // 敌人名
    this.add.text(W/2,H*0.48,${JSON.stringify(enemyName)},{fontSize:'13px',color:T.enemy,fontStyle:'bold'}).setOrigin(0.5).setDepth(7)
    // 开场台词
    var _intro=this.add.text(W/2,20,${JSON.stringify(openLine)},{fontSize:'11px',color:T.uiText,wordWrap:{width:W-40},align:'center'}).setOrigin(0.5).setDepth(8)
    this.tweens.add({targets:_intro,alpha:{from:1,to:0.3},delay:2500,duration:1000})
    // 场地加成提示
    ${buffNotice}
    // 机制
    ${mechCode}
  }
}`.trim()
}
