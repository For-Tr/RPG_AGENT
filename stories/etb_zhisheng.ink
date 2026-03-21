# author: AI Scriptwriter
# title: 极昼之下·终止事务所

VAR trust_linan = 0
VAR suspicion_level = 0
VAR bai_sheng_resolve = 0

-> prologue

// ═══════════════════════════════════════════════════
//  序章·黑色
// ═══════════════════════════════════════════════════

=== prologue ===
# scene: black_void
# bgm: bgm_void
# character: none

黑色。

还是黑色。

不见五指的黑，一望无际的黑，让人瞬间陷入黑色恐惧。

宇宙就诞生在这奇妙的黑中，一颗颗发光体的出现，让这里有了光亮。

# effect: fade

2376年，地球第十次科技革命的发展，让人类实现了永生，最早一批植入"极昼"芯片的人已经多活了一百年。

大量现代医院开始倒闭……逐日公司由此成为世界中心。

-> awakening

// ═══════════════════════════════════════════════════
//  第一幕·觉醒与沉思
// ═══════════════════════════════════════════════════

=== awakening ===
# scene: office_morning
# bgm: bgm_ambient
# character: none

白生猛地睁眼，大脑一片空白。

唯有一件事清晰——

他是地球生命终止事务局（Earth Termination Bureau）A市终止事务所的总负责人。

随着记忆浮现，他平复了许多，望向窗外那栩栩如生太阳形状事务所的标志，陷入了沉思。

# character: bai_sheng thinking center

ETB，简称地球生命终止事务局。

全球35%的人已经实现了永生，但植入芯片并不等于变年轻——很多人身体只能停留在50到60岁之间，这样的人是终止事务所的主要客户。

每一个出生必须应对一个死亡名额：第一，自然死亡；第二，终止事务局（自愿死亡）。

他又想起了今天的工作。

* [打开今日的工作日志] -> work_log
* [继续望向窗外，沉思片刻] -> window_gaze

// ─────────────────────────────────────────────

=== window_gaze ===
# scene: office_morning
# bgm: bgm_ambient

窗外的太阳形标志在晨光中无声旋转。

# character: bai_sheng thinking center

人类的婚姻成了期限制——允许与对方结婚20年，可以续约或者解除。

工作成了轮换制度——永生者必须遵守30年一换。

生育许可制度……一次婚姻只能抽一次孕育权，但允许生育配额交易。

白生盯着那个标志，心里浮起一个无法驱散的问题：

这，算是生命吗？

# effect: fade

-> li_nan_arrival

// ─────────────────────────────────────────────

=== work_log ===
# scene: office_morning
# bgm: bgm_ambient

# character: bai_sheng normal center

光脑屏幕展开，今日档案整洁而冰冷：

「自杀未遂 · 1人 · 上面要求亲自处理。」

白生合上屏幕，深吸一口气。

-> li_nan_arrival

// ═══════════════════════════════════════════════════
//  第二幕·李楠
// ═══════════════════════════════════════════════════

=== li_nan_arrival ===
# scene: office_morning
# bgm: bgm_ambient

咚咚咚。

伴随着轻轻的敲门声，思绪被拉回现实。

"白所长，这是今天自杀未遂的人，上面要求您亲自处理。"

# character: staff normal right

工作人员将押送至此的人推了进来——身穿灰色T恤，洗褪色的牛仔裤，一脸络胡，头发乱糟糟。

# character: li_nan disheveled left
# character: bai_sheng normal center

工作人员在心里轻轻打量：A市65%的永生率，多么令人骄傲的数据，总有一些不知好歹的人寻死，拉低A市的数据。

白生抬眼点头示意，随即工作人员将他拷了起来，拉出安全距离。

那人随意地坐在白生正对面的沙发上。

白生平淡地开口：

白生："根据地球宪法规定，未自然死亡或未经终止事务所结束生命，你可知道要受到怎样的惩罚吗？李楠先生。"

# effect: pause

低垂的眼眸，干裂的嘴唇勾起一抹自嘲的弧度，干哑的嗓音随后响起。

李楠："你知道100年是多少天吗？"

见白生沉默不语，他又继续：

李楠："是36500天，是875999.8个小时，是52560000分钟。"

* [按程序宣读法条] -> read_law
* [先问他为什么这么说] -> ask_why

// ─────────────────────────────────────────────

=== ask_why ===
# scene: office_morning
# bgm: bgm_ambient

# character: bai_sheng thinking center

这不在规程里，但白生还是开了口。

白生："你数过？"

李楠抬起眼来，眼神里有一种说不清的东西——不是愤怒，更像是疲惫到了极致。

# character: li_nan sad left

李楠："我活了153年，白先生。53岁植入芯片，之后的100年，每一天我都在数。"

沉默。

白生收回目光，翻开抽屉里的厚厚档案。

~ trust_linan += 1

-> read_law

// ─────────────────────────────────────────────

=== read_law ===
# scene: office_morning
# bgm: bgm_tense

# character: bai_sheng normal center

白生打开抽屉，翻开一本厚厚的书：

白生："根据地球宪法第二百三十六条规定，我需要在你面前宣读，未经终止事务所的程序，自行结束生命且自杀未遂的公民，将被终生剥夺公民权利包括生命权，永远都为地球生命运转中心带来贡献。"

# character: li_nan angry left

李楠听完，哈哈大笑：

李楠："生命哈哈哈哈哈哈，什么狗屁生命，我不是想死，我是活不下去了，你们这些极昼走狗，你们都是机器人！这么活着是干什么！"

# effect: shake

工作人员加重了手上的力度才将他压回座位。

# character: bai_sheng normal center

白生继续按着程序走：

白生："李楠编号L9657，53岁植入芯片，曾有过两次婚姻，两次均未抽到过孕育权，生命贡献值为零，按照相关规定被编入生命运转中心，永远为此机构工作。"

工作人员随即押着人离开了这里。

李楠在离开房间的过程中眼球红血丝布满，发疯嘶吼：

# character: li_nan angry left

李楠："呵，狗屁！这个地球都被逐日毁了，什么意义都不存在！生命是什么样子都不可能是永恒不变的。"

# character: none

房间里，沉默了下来。

~ suspicion_level += 1

* [打开沈局的申请] -> shen_yue_call
* [独自坐在椅子上，想了很久] -> office_alone

// ─────────────────────────────────────────────

=== office_alone ===
# scene: office_morning
# bgm: bgm_ambient

# character: bai_sheng thinking center

活不下去了。

不是想死，是活不下去了。

这两句话，白生在这份工作里，已经听过太多次了。

但不知道为什么，今天，他又想了一遍。

他拿起光脑，接受了沈局的申请。

~ bai_sheng_resolve += 1

-> shen_yue_call

// ═══════════════════════════════════════════════════
//  第三幕·沈越与任务
// ═══════════════════════════════════════════════════

=== shen_yue_call ===
# scene: office_morning
# bgm: bgm_ambient

手边的光脑弹出一则申请，来自总局长。

按下同意。

# character: shen_yue serious right

全息影像里，一个看着三十多岁的男人，身穿ETB的白色正装，右肩金色太阳的徽章——那是ETB最高领导人才能佩戴的。

白生："沈局，请问您有什么事吗？"

沈越面无表情，但眼神的威严不敢让人忽视。

沈越："白所长，近来A市的情况可不太好，自杀率直线飙升，上面怀疑这种情况是有组织的，不是突发的，而且过几天会派一名系统的安全负责人协助你，请尽快彻查，愿太阳神保佑你。"

# character: bai_sheng normal center

白生点点头。

白生："好的局长，愿太阳神保佑您。"

# character: none

# effect: fade

~ suspicion_level += 1

* [整理思路，去光明医院例行检查] -> hospital_approach
* [先查阅自杀案件的档案记录] -> check_files

// ─────────────────────────────────────────────

=== check_files ===
# scene: office_morning
# bgm: bgm_tense

# character: bai_sheng thinking center

白生拉取了近三个月的A市自杀案档案。

数据用冷静的方式呈现着一种令人不安的规律——

每一个案件，涉事人员都是永生者，都有着同一个特征：生育权的缺失，婚姻的到期，工作轮换的幻灭。

他们活得太久，却失去了所有让"活着"变得有意义的事。

有组织的？

或者，这只是一种……蔓延？

~ bai_sheng_resolve += 1
~ suspicion_level += 1

-> hospital_approach

// ═══════════════════════════════════════════════════
//  第四幕·光明医院
// ═══════════════════════════════════════════════════

=== hospital_approach ===
# scene: hospital_exterior
# bgm: bgm_holy

那不是一栋"建筑"，更像一座被人为建造的太阳。

整座医院呈环状向上堆叠，数百层白色结构层层展开，每一层边缘都嵌着发光装置，远远看去，像一圈一圈凝固的光晕。

# character: none

白生看着脚下，没有阴影。

连影子都被削弱到几乎消失。

入口处竖立着一面高达数十米的"基因墙"。

墙体并非实体，而是由流动的数据构成——无数细小的光点在空中排列、重组，像是活着的编码。

当白生靠近时，那些光点突然向他汇聚。

扫描。识别。确认。

光流像潮水一样从他身上退开，一条通道缓缓打开。

——只允许"永生者"通行。

而另一侧，是完全不同的入口：灰色，低矮，拥挤。

那是"未植入者"的通道。

两边之间，仅隔一条线，却像两个世界。

# effect: fade

-> hospital_nun

// ─────────────────────────────────────────────

=== hospital_nun ===
# scene: hospital_interior
# bgm: bgm_holy

# character: nun normal right

迎面走来一个身穿修女装的年轻女性，脖子上的太阳挂饰随着步伐在晃动。

她合紧双手，虔诚地祈祷：

修女："愿太阳神保佑你，莉娅院长已经等候多时。"

# character: bai_sheng normal center

白生回了礼节，却有些惊讶——没想到是院长亲自检查。

坐上传送梯，几个呼吸的时间，已经到了院长专属工作室。

-> liya_examination

// ═══════════════════════════════════════════════════
//  第五幕·莉娅院长
// ═══════════════════════════════════════════════════

=== liya_examination ===
# scene: hospital_lab
# bgm: bgm_ambient

# character: liya_working left

莉娅已经换好了工作服，向白生示意。

白生还是第一次见到院长——戴着口罩，白皙的皮肤，眉眼间是一种淡淡的温柔，但看起来只有二十岁左右。

# character: bai_sheng normal center

她熟练地引导着白生躺在观测台，耳边露出不多的栗子色的发丝，琥珀色的眼睛微微眯起，示意他不要担心。

机器的光渐渐扫过白生的全身，屏幕显现出数据，莉娅认真地敲代码，拿着上个月的数据对比。

过了几分钟，她脱下口罩和大白褂，将机器归位。

# character: liya_normal left

* [询问检查结果] -> ask_result
* [提起自己的异常状态] -> tell_symptom

// ─────────────────────────────────────────────

=== ask_result ===
# scene: hospital_lab
# bgm: bgm_ambient

# character: bai_sheng normal center

白生："检查结果如何？"

莉娅回过头，笑咪咪地说：

# character: liya_smile left

莉娅："白先生，一切都好，愿太阳神保佑您。"

她开始将文档归位。

白生的眼神在她身上多停留了几秒。

白生："最近总是感觉自己的状态很差，像是突然睡着了，醒来后我的记忆会有几秒空白，然后慢慢清晰。"

~ suspicion_level += 1

-> liya_reply

// ─────────────────────────────────────────────

=== tell_symptom ===
# scene: hospital_lab
# bgm: bgm_ambient

白生看着她将文档归位，将眼神多停留了几秒。

# character: bai_sheng thinking center

白生："最近总是感觉自己的状态很差，像是突然睡着了，醒来后我的记忆会有几秒空白，然后慢慢清晰。"

~ suspicion_level += 1

-> liya_reply

// ─────────────────────────────────────────────

=== liya_reply ===
# scene: hospital_lab
# bgm: bgm_ambient

# character: liya_smile left

莉娅回过头，笑咪咪地说：

莉娅："白先生，一切都好，可能是最近工作太累了吧，如果你愿意的话我可以为你做一个芯片保养，愿太阳神保佑您。"

# character: bai_sheng normal center

白生回礼摆摆手，礼貌地拒绝了。

* [问莉娅是否了解近期A市自杀率攀升的情况] -> ask_liya_about_cases
* [告辞，准备离开] -> leave_hospital

// ─────────────────────────────────────────────

=== ask_liya_about_cases ===
# scene: hospital_lab
# bgm: bgm_tense

# character: bai_sheng thinking center

白生："院长，近来光明医院这边，有没有留意到一些……情绪异常的永生者来就诊？"

# effect: pause

莉娅的动作微微顿了一下，转过身来，眼神依旧是那种淡淡的温柔，但多了什么，白生一时说不清。

# character: liya_normal left

莉娅："白先生，这类情况自然有。芯片不负责心灵，这是我们一直以来的遗憾。"

她停顿了一下，随即补充：

莉娅："愿太阳神保佑他们。"

白生凝视着她，没有再问。

~ suspicion_level += 1
~ trust_linan += 1

-> leave_hospital

// ─────────────────────────────────────────────

=== leave_hospital ===
# scene: hospital_interior
# bgm: bgm_holy

# character: nun normal right

那名修女又继续送白生下去。

修女："院长今天心情看起来很好呢。"

# character: bai_sheng normal center

白生一挑眉：

白生："是吗，我倒是第一次见，但感觉她今天还有点紧张。"

修女惊讶地捂嘴笑了笑：

# character: nun smile right

修女："白所长真会开玩笑，院长虽然每月接待的人数有限，但她可是极昼系统开发的初始人员之一呢。"

她两眼冒小星星，一脸崇拜。

# character: bai_sheng thinking center

初始成员。

这个院长真有意思——有医院，还是教主，又是研发人员，一个人担任的身份还挺多的。

# effect: fade

-> rain_chapter

// ═══════════════════════════════════════════════════
//  第六幕·雨·第二章开端
// ═══════════════════════════════════════════════════

=== rain_chapter ===
# scene: rainy_city
# bgm: bgm_rain

雨突如其来的降临在A市的上空，像被无形的东西往下按。

没有雷声。

只是沉。

风携带着灰尘灌入室内。

# character: bai_sheng sad center

白生紧闭的双眼上睫毛轻颤，眉毛微皱，阴暗的天让这个男人看起来蒙上了一层忧郁。

今天，他接待了一个活了153年、数过52560000分钟的男人。

今天，他被要求彻查一场可能有组织的"自杀潮"。

今天，他看见了两个入口——一个光，一个暗，仅隔一条线。

* [想起李楠说的话——"活不下去了"] -> think_linan
* [开始整理案件线索] -> organize_clues
* [给沈越回复调查进展] -> report_shen

// ─────────────────────────────────────────────

=== think_linan ===
# scene: rainy_city
# bgm: bgm_rain

# character: bai_sheng sad center

"我不是想死，我是活不下去了。"

这句话一直在白生脑中回荡。

他翻出李楠的档案——两次婚姻，两次均未抽到孕育权，生命贡献值为零。

一个人活了153年，失去了所有能让活着变得有意义的东西。

然后被送进"生命运转中心"，永远工作。

~ trust_linan += 2
~ bai_sheng_resolve += 1

白生：（内心）……这，算是惩罚，还是另一种延续？

* [决定去探望李楠] -> visit_linan
* [继续整理案件线索] -> organize_clues

// ─────────────────────────────────────────────

=== visit_linan ===
# scene: life_center
# bgm: bgm_tense

生命运转中心。

这里的人，不再有名字，只有编号。

# character: li_nan tired left

李楠——现在是L9657——坐在一张灰色的桌子前，做着重复的数据录入工作。

他抬起头，看见白生走进来，眼神里闪过一丝复杂，随即恢复了漠然。

李楠："来看我？还是来确认我没死透？"

# character: bai_sheng thinking center

白生在他对面坐下。

白生："你说的那句话——'生命是什么样子都不可能是永恒不变的'。"

李楠沉默。

白生："是谁教你的？"

# effect: pause

# character: li_nan tired left

李楠的目光微微颤了一下，随即低下头，继续敲击着面前的数据。

李楠："……我自己想的。"

~ trust_linan += 2
~ suspicion_level += 2

* [继续追问] -> press_linan
* [点头离开，若有所思] -> leave_thoughtful

// ─────────────────────────────────────────────

=== press_linan ===
# scene: life_center
# bgm: bgm_tense

# character: bai_sheng normal center

白生："李楠先生，A市近三个月，有十七名永生者尝试以非规程方式结束生命，这个数字，是过去十年的总和。"

# effect: pause

# character: li_nan tired left

李楠的手停了下来。

李楠："……所以呢？"

白生："所以我想知道，这是不是巧合。"

李楠慢慢抬起头，目光直视白生，那双眼睛里——白生第一次看见了某种清醒的东西。

李楠："白所长，你是一个永生者，你有没有数过，你活了多久了？"

沉默。

李楠："数一数，然后你再想想，这算不算巧合。"

~ trust_linan += 3
~ bai_sheng_resolve += 2
~ suspicion_level += 1

-> leave_thoughtful

// ─────────────────────────────────────────────

=== organize_clues ===
# scene: rainy_city
# bgm: bgm_tense

# character: bai_sheng thinking center

白生在光脑上展开案件网络图：

十七人，年龄跨度从98岁到两百岁以上，覆盖A市各个区域。

唯一共同点——全部是永生者，全部在失去某种"意义"之后。

但有一个细节，引起了他的注意：

其中三个人，在事件发生前，都去过光明医院。

~ suspicion_level += 2

* [标记莉娅院长为重点关注对象] -> mark_liya
* [先去和沈越汇报，等待安全负责人到来] -> report_shen

// ─────────────────────────────────────────────

=== mark_liya ===
# scene: rainy_city
# bgm: bgm_tense

# character: bai_sheng thinking center

白生在光脑上，将莉娅院长的名字标记为黄色。

不是怀疑。

只是……那种感觉，像是看见了一道没有来由的缝隙。

~ suspicion_level += 1
~ bai_sheng_resolve += 1

-> report_shen

// ─────────────────────────────────────────────

=== report_shen ===
# scene: rainy_city
# bgm: bgm_ambient

# character: bai_sheng normal center

白生给沈越发了一条加密信息：

「初步排查完成。案件存在规律性，但尚无直接证据指向组织行为。等待安全负责人到位后，共同研判。」

光脑合上。

窗外的雨，还在下。

# effect: fade

-> chapter_end

// ═══════════════════════════════════════════════════
//  尾章·雨中的问题
// ═══════════════════════════════════════════════════

=== leave_thoughtful ===
# scene: rainy_city
# bgm: bgm_rain

# character: bai_sheng sad center

白生走出生命运转中心的大门，雨水打湿了他的肩头。

他站在路边，没有立刻叫车。

你活了多久了？

他低下头，在光脑上调取了自己的档案。

他活了……

# effect: pause

这个数字，他已经很久没有细看了。

~ bai_sheng_resolve += 2

-> chapter_end

// ─────────────────────────────────────────────

=== chapter_end ===
# scene: rainy_city
# bgm: bgm_rain
# character: none

# effect: fade

这个城市里，有65%的人实现了永生。

没有人问过：永生之后，然后呢？

白生站在雨中，望着远处那座环状的白色医院，在云雾里发出柔和的光晕，像一圈一圈凝固的光。

从下面看，它像太阳。

从旁边看，它没有影子。

安全负责人，还有两天到达。

那个问题，还没有答案。

但这场雨，已经开始了。

{ bai_sheng_resolve >= 4:
  【第一章完·觉醒的重量】
- else:
  【第一章完·沉默的洪流】
}

-> END
