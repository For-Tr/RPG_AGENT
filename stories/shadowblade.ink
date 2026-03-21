VAR game_result = ""

-> ch1_start

// ══════════════════════════════════════════
// 第一章：霓虹雨夜
// ══════════════════════════════════════════

=== ch1_start ===
# scene: rainy_street
# character: lingxiao normal center

霓虹灯的倒影在水洼里颤抖。新北京，2087年，深夜11点47分。

凌霄站在老城区的屋檐下，任由雨水打在皮草夹克边缘。
今晚距离搭档韩朔被暗杀——整整六个月了。

# character: lingxiao normal left

凌霄：（低头看了看手腕上的全息投影）还有十三分钟。

旁白：情报来自阿梅——龙爪集团的中层干部今晚会出现在「锈蚀酒吧」。这是六个月来，第一条能落地的线索。

# chapter_end: 2

* [推开酒吧的门] -> ch1_bar_enter
* [先在外面观察一下] -> ch1_observe

=== ch1_observe ===
# scene: rainy_street

凌霄退到巷口阴影里，眯起眼睛扫过酒吧外的人流。

两个便装男人倚着门，看似抽烟，却始终没把目光从路口移开。
职业保镖的站姿，不是本地混混。

凌霄：（心想）有埋伏。正面进不合算。

旁白：凌霄绕到酒吧后门，发现一条没锁的通风管道入口。

-> ch1_bar_enter

=== ch1_bar_enter ===
# scene: bar
# character: mei normal right

酒吧里弥漫着廉价合成威士忌和电子烟雾的混合气味。
舞台上，一个半机械歌手用沙哑的嗓音唱着上个世纪的老歌。

阿梅坐在吧台角落，见凌霄进来，扯了扯嘴角。

# character: mei normal center

阿梅：你还活着，我就放心了。情报费先付。

凌霄：说。

阿梅：龙爪的人今晚在这里谈一笔军火生意。中间人叫王胖子，就是那边——穿红夹克、脑后有金属接口的那个。搞定他，你就有见陈博的机会。

-> ch1_end

=== ch1_end ===
-> ch2_start

// ══════════════════════════════════════════
// 第二章：仓库对峙
// ══════════════════════════════════════════

=== ch2_start ===
# scene: warehouse
# character: lingxiao normal center

王胖子把地址发到凌霄的全息腕表上：「旧城仓库区，B栋17号，午夜十二点」。

凌霄提前二十分钟到了。
仓库里的灯光昏黄，角落堆着锈迹斑斑的集装箱。

旁白：三个持枪守卫正在清场。其中一个走向凌霄。

# character: guard normal right

守卫：停！这里是私人场所——

凌霄已经先动手了。

# game: battle difficulty=normal enemy=guard reward=keycard

{ game_result == "win":
    # character: lingxiao normal center
    凌霄蹲下身，从守卫口袋里翻出一张门禁卡。
    凌霄：比预想的快。
    旁白：凌霄顺利清场，走向仓库深处。
- else:
    # character: lingxiao normal center
    凌霄摸了摸肋下的伤口——不深，但要命的位置。
    凌霄：（咬牙）还能撑。
    旁白：负伤的凌霄放弃了正面突破，借着集装箱的掩护慢慢渗透进去。
}

# chapter_end: 3

* [直接冲向仓库深处] -> ch2_rush
* [谨慎搜索，确认有无其他威胁] -> ch2_careful

=== ch2_rush ===
# character: lingxiao normal center

凌霄没有停步。每一秒的等待都可能让目标转移。

旁白：内部又遭遇两名守卫，凌霄用电击手套解决了他们。
仓库中心的房间门半掩着，里面有说话的声音。
-> ch2_end

=== ch2_careful ===
# character: lingxiao normal center

凌霄贴着墙面，逐格清空视角盲区。
一台监控终端被他发现了——屏幕上显示仓库内部共有五个热成像光点。

凌霄：（心想）两个在里间，一个藏在货架上面……狙击手。

旁白：摸清了敌情，凌霄绕过狙击手，直扑里间。
-> ch2_end

=== ch2_end ===
-> ch3_start

// ══════════════════════════════════════════
// 第三章：真相浮出水面
// ══════════════════════════════════════════

=== ch3_start ===
# scene: warehouse
# character: chen_bo normal center

里间的椅子上，陈博正靠着，点着一支雪茄。
他见到凌霄，不但没有惊慌，反而慢条斯理地吹了口烟。

陈博：凌霄。你比我预期的早到了十分钟。

# character: lingxiao normal left

凌霄：韩朔。是你下的命令。

陈博：是啊。但你知道吗，凌霄——你搭档那份举报资料，递给了错误的人。韩朔死，是因为他发现了联合特区的一个秘密……一个连我都只是执行者的秘密。

凌霄：你在甩锅。

# character: chen_bo normal right

陈博推过来一块芯片。

陈博：这里面是完整的证据链——幕后人的身份，资金流向，所有人的名字。你拿走它，你要的「真相」都在里面。但代价是……放我离开。

旁白：凌霄盯着那块芯片，手指慢慢收紧又松开。

# chapter_end: 4

* [接受交易，拿走芯片] -> ch3_deal
* [拒绝，把陈博带走] -> ch3_arrest
* [趁陈博分心，袭击他] -> ch3_attack

=== ch3_deal ===
# character: lingxiao normal center

沉默了三秒，凌霄伸手把芯片扫进口袋。

凌霄：如果这里面有一个字是假的——你知道我会找到你。

陈博：当然。祝你好运，凌霄。

旁白：陈博的人从侧门把他带走。凌霄一个人站在空仓库里，盯着那块小小的芯片。

旁白：韩朔的脸浮现在脑海里。这不是结束，这只是开始。
-> ch3_end

=== ch3_arrest ===
# character: lingxiao normal center

凌霄：交易免谈。你跟我走。

陈博的脸色变了。他摁下了椅子扶手上的按钮。

旁白：仓库四周的暗格突然打开——八名武装人员涌了进来。

# game: battle_boss difficulty=hard enemy=battle_boss reward=evidence

{ game_result == "win":
    # character: lingxiao normal center
    旁白：最后一名守卫倒下。凌霄拎起陈博的衣领。
    凌霄：走。你亲口把每一个名字说出来。
    陈博：（颤抖）好……好……
- else:
    # character: lingxiao normal center
    旁白：寡不敌众，凌霄被压制在地。陈博站起来，整了整西装。
    陈博：你是个厉害的人，凌霄。可惜……
    旁白：凌霄在失去意识前，把芯片踢进了通风口缝隙里。
}
-> ch3_end

=== ch3_attack ===
# character: lingxiao normal center

凌霄装作思考，手指悄悄移向腰间。

旁白：就在陈博目光扫向芯片的那一刻，凌霄出手了。

# game: battle difficulty=easy enemy=guard reward=evidence

{ game_result == "win":
    # character: lingxiao normal center
    旁白：速战速决。凌霄把昏迷的陈博捆好，把那块芯片和证据一起装进袋子。
    凌霄：韩朔……等我。
- else:
    # character: chen_bo normal center
    旁白：陈博的反应比预想的快，背后的人同时涌来。
    陈博：（冷笑）可惜了。
}
-> ch3_end

=== ch3_end ===
-> ch4_start

// ══════════════════════════════════════════
// 第四章：屋顶上的抉择（终章）
// ══════════════════════════════════════════

=== ch4_start ===
# scene: rooftop
# character: lingxiao normal center

黎明前最黑暗的时刻，凌霄站在28层楼的屋顶上。
城市的霓虹灯还在运转，像永远不会停歇的假笑。

凌霄把芯片放进了加密频道。发送目标：联合特区独立调查委员会。

# character: lingxiao normal left

凌霄：（对着风说）韩朔，够了吗？

旁白：手机在口袋里震动——是阿梅发来的消息：「监控局已经开始追踪你的信号。你有三分钟。」

* [消失在城市里，继续做一把无名暗刃] -> ch4_disappear
* [站在原地等待，以自首换取证据的曝光] -> ch4_surrender

=== ch4_disappear ===
# character: lingxiao normal center

凌霄把手机摔进了楼下的水箱。
换上备用的空白身份芯片，戴上帽子。

旁白：在监控无人机覆盖到屋顶之前，他已经消失在楼梯间的阴影里。

旁白：新北京的早高峰开始了，没有人知道昨晚发生了什么。
但三天后，联合特区十七名高官同时被捕的新闻，占据了所有频道的头条。

旁白：凌霄在一家小餐馆里，盯着全息屏幕，喝了一口早已凉掉的豆浆。

凌霄：（轻声）够了。

-> END

=== ch4_surrender ===
# character: lingxiao normal center

凌霄把手插进口袋，在屋顶边缘坐了下来。

旁白：无人机的探照灯在三分零八秒后扫到了他。
特警队在七分钟后登上屋顶。

旁白：凌霄没有抵抗。

旁白：审讯室里，凌霄把芯片递上去，把每一件事从头到尾说了一遍。
三个月后，那份证据让联合特区十七名高官锒铛入狱。

旁白：凌霄拒绝了减刑申请。他说：「规矩是规矩，不能因为目的正确就不算数。」

旁白：狱中第一个夜晚，他睡得很好。

-> END
