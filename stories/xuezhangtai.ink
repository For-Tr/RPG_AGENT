# author: AI Scriptwriter
# title: 雪中悍刀行·禄球儿

VAR memory_triggered = false
VAR trust_level = 0
VAR chosen_path = 0

-> prologue

// ═══════════════════════════════════════════════════
//  序章·北凉城头
// ═══════════════════════════════════════════════════

=== prologue ===
# scene: prologue
# bgm: melancholy
# character: none

北凉，西北边境。

绵延千里的拒北城城墙上，风雪如刀。

这片土地埋着三十万将士的骨血，也托举着一个少年不得不背负的命运。

世人皆知北凉王徐骁，铁马金戈，一生无败仗。

却少有人知，那个被父亲送去江湖游历、历经三年磨砺的世子徐凤年，在某个大雪的夜晚，独自坐在王府后院的石阶上，一动不动。

# effect: fade

今夜，他在等一个人。

或者说——那个人已经等了他很久了。

-> courtyard_opening

// ═══════════════════════════════════════════════════
//  第一幕·庭院雪夜
// ═══════════════════════════════════════════════════

=== courtyard_opening ===
# scene: courtyard
# bgm: melancholy
# character: none

北风呼啸，雪花纷纷扬扬地落在北凉王府的后院。

徐凤年独自坐在石阶上，任由积雪覆满肩头，仿佛一尊失去生气的石像。

不知过了多久，一个臃肿的身影缓缓走近。

脚步声沙沙的，踩在雪地上，就像他这个人一样——笨重，却踏实。

# character: chu_lushan normal left

褚禄山：世子殿下，雪大了，小心着凉。

徐凤年没有回应，目光空洞地望着远处灰蒙蒙的天际。

褚禄山站了一会儿，没有离开。

他从怀里掏出一个热汤婆子，笨手笨脚地塞进徐凤年的手里。

# character: xu_fengnian sad center

徐凤年下意识地攥住了，指尖传来的热度让他微微一怔。

三年游历，他几乎忘了这种感觉。

# character: chu_lushan gentle left

褚禄山轻轻叹了口气，艰难地弯下腰来。

# effect: fade

他伸出粗糙的手，轻轻揉了揉徐凤年的脑袋，动作轻柔得像是在触碰一件易碎的珍宝。

褚禄山：虽然很失望没有听到想要的答案。但是，世子殿下，你可能忘了——

褚禄山的声音带着一丝颤抖，像是说到了压在心底很久的话。

褚禄山：在你小的时候，在那么多义子中，始终是你跟那个憨傻憨傻的禄球儿最亲。

# character: xu_fengnian shocked center

徐凤年的身体微微一震。

褚禄山：禄球儿我也从来都以此为荣，比打了胜仗还要开心。

~ memory_triggered = true

* [沉默不语，攥紧了汤婆子] -> silent_response
* [缓缓抬起头，眼神复杂] -> look_up
* [轻声唤他] -> call_name

// ─────────────────────────────────────────────

=== silent_response ===
# scene: courtyard

徐凤年依旧沉默，但攥紧的拳头泄露了他内心的波澜。

那个烫手的汤婆子，他没有放开。

# character: chu_lushan sad left

褚禄山苦笑着收回手，缓缓直起身来。

褚禄山：罢了，罢了……有些事，强求不得。

他转身欲走，臃肿的背影在雪中显得格外萧索。

# effect: fade

雪越下越大，将他的脚印一点一点覆盖。

徐凤年盯着那道背影，喉咙里有什么东西哽着，说不出口。

* [叫住他] -> call_back
* [任他离去，独自坐在雪中] -> let_go

// ─────────────────────────────────────────────

=== look_up ===
# scene: courtyard

徐凤年缓缓抬起头，眼眶微红，眼神里有说不清的情绪。

# character: xu_fengnian sad center

徐凤年：……对不起。

这三个字说出口，仿佛耗尽了他全部的力气。

他从未轻易道歉，也从未轻易认输。

但眼前这个人，让他所有的防线都失了效。

# character: chu_lushan loyal left

褚禄山愣了一下，随即露出一个憨厚的笑容，笑得眼睛眯成了缝。

褚禄山：世子殿下何出此言？禄球儿从未怪过您，一天也没有。

~ trust_level += 2

徐凤年：你应该怪我的。

褚禄山：凭什么？

徐凤年：因为我让你等了太久。

沉默。

褚禄山挠了挠头，憨憨地笑了。

褚禄山：禄球儿等得起。只要世子殿下回来，等多久都值。

# effect: fade

-> memory_scene

// ─────────────────────────────────────────────

=== call_name ===
# scene: courtyard

徐凤年：禄球儿……

声音很轻，几乎被风雪淹没，但落在褚禄山耳中，却重若千钧。

这个久违的称呼让褚禄山浑身一颤，脚步顿住。

# character: chu_lushan shocked left

褚禄山：世……世子殿下？

他转过身，眼眶已经红了，却还在傻傻地笑，像个刚得了糖的孩子。

# character: xu_fengnian normal center

徐凤年：我说，禄球儿。

徐凤年站起身来，拍了拍肩上的积雪，神情平静，语气却多了一分郑重。

徐凤年：还是那个禄球儿。我也……还是那个徐凤年。

# effect: flash

~ trust_level += 3

褚禄山的泪水终于没忍住，顺着脸颊滚落，砸进雪地里。

他伸出手，结结实实地抓住了徐凤年的肩膀，像是要确认这不是梦。

-> happy_reunion

// ═══════════════════════════════════════════════════
//  第二幕·追回与记忆
// ═══════════════════════════════════════════════════

=== call_back ===
# scene: courtyard

徐凤年：等一下。

声音不大，但褚禄山的脚步立刻停住了。

他一直在等这句话。

# character: chu_lushan gentle left

褚禄山慢慢转过身，眼角有泪光，嘴角却在笑。

褚禄山：世子殿下还有何吩咐？

# character: xu_fengnian sad center

徐凤年沉默片刻，没有给出一个堂皇的理由。

他只是问：

徐凤年：你还记得吗？小时候，你背着我跑遍整个北凉城，说要让我看遍城里所有的热闹。

# character: chu_lushan gentle left

褚禄山一愣，随即笑得更憨了。

褚禄山：记得！怎么不记得！那天您非要去看西市的杂耍，还嫌禄球儿跑得慢，一直揪着禄球儿的耳朵。

~ trust_level += 1

徐凤年：那天你跑了多少路？

褚禄山：大概……大半个北凉城？

徐凤年：你累吗？

褚禄山想了想，摇了摇头。

褚禄山：不累。世子殿下高兴，禄球儿就不觉得累。

# effect: fade

-> memory_scene

// ─────────────────────────────────────────────

=== let_go ===
# scene: courtyard_night
# bgm: wind

徐凤年看着褚禄山的身影渐渐消失在雪幕中，直到再也看不见。

北风卷起地上的积雪，像一双无形的手，要将所有的痕迹抹去。

# character: xu_fengnian sad center

徐凤年（内心）：禄球儿……

他攥着那个汤婆子，热意已经渐渐散去。

就像他与那段过去之间，隔着越来越深的雪。

徐凤年（内心）：对不起。这句话，我终究还是没能说出口。

-> bittersweet_interlude

=== bittersweet_interlude ===
# scene: courtyard_night
# bgm: wind

夜深了。

雪还在下。

徐凤年独坐良久，直到一个熟悉的声音，从院墙外传来。

# character: chu_lushan gentle left

褚禄山：世子殿下！

他又回来了。

怀里抱着一个食盒，气喘吁吁，脸上的汗珠都要被冻住了。

褚禄山：禄球儿去厨房热了点东西，世子殿下一定没有吃饭。

# character: xu_fengnian sad center

徐凤年：……你怎么又回来了。

褚禄山：禄球儿不放心。

一句话，简单至极，却让徐凤年无言以对。

~ trust_level += 1

* [接过食盒] -> share_meal
* [问他为什么不走] -> ask_why_return

=== share_meal ===
# scene: courtyard_night

徐凤年默默接过食盒，打开来，是一碗热腾腾的羊肉汤。

# character: xu_fengnian normal center

两个人就这么坐在雪地里，一人捧着一碗汤，谁也没说话。

但那沉默里，有什么东西，悄悄愈合了。

-> late_night_talk

=== ask_why_return ===
# scene: courtyard_night

徐凤年：我以为你走了。

褚禄山：走了又怎样，心里还是惦记着嘛。

# character: chu_lushan gentle left

他笑了笑，把食盒往徐凤年面前推了推。

褚禄山：趁热吃，凉了就不好喝了。

-> late_night_talk

=== late_night_talk ===
# scene: courtyard_night
# bgm: melancholy

热汤驱散了一些寒意。

# character: xu_fengnian normal center
# character: chu_lushan gentle left

褚禄山：世子殿下，禄球儿有一句话，想问很久了。

徐凤年：说。

褚禄山：您……还好吗？

不是问武功，不是问北凉，不是问那三年经历了什么。

就是——还好吗。

# character: xu_fengnian sad center

徐凤年沉默了很久。

徐凤年：……不好。

褚禄山：那就先不好着。禄球儿陪着您。

~ trust_level += 2

-> sad_but_together_ending

// ═══════════════════════════════════════════════════
//  回忆——北凉王府的阳光岁月
// ═══════════════════════════════════════════════════

=== memory_scene ===
# scene: memory
# bgm: nostalgic
# character: none

# effect: fade

【回忆·第一章——最好的年纪】

多年前的北凉王府，阳光正好，风里带着栀子花的香气。

一个小男孩骑在一个胖乎乎的青年肩上，笑得前仰后合，手里攥着半块糖葫芦。

# character: chu_lushan gentle left

小徐凤年：禄球儿！禄球儿！再跑快点！你是老乌龟吗！

青年褚禄山气喘吁吁，却憨笑着，迈开步子在小院里转圈。

褚禄山：嘞！坐稳咯！小心掉下来！

小徐凤年：摔下来也不怕，有你接着嘛！

褚禄山：……世子殿下，您对禄球儿可真有信心。

那时的徐凤年还不懂什么叫北凉，什么叫命运，什么叫生死。

他只知道，骑在禄球儿的肩膀上，可以看见院墙外开着的杏花。

# effect: fade

-> memory_fight

=== memory_fight ===
# scene: memory
# bgm: nostalgic
# character: none

【回忆·第二章——那顿打】

那一年，小徐凤年八岁，禄球儿十五岁。

王府里的几个义子欺负徐凤年年纪小，趁着老王爷不在，把他的书都撕了。

# character: xu_fengnian shocked center

小徐凤年气得跳脚，却因为年纪太小打不过，只能憋着眼泪。

那些人哄笑着离开了，留他一个人蹲在院子里捡碎纸。

然后，是一大片阴影遮住了阳光。

# character: chu_lushan loyal left

胖乎乎的禄球儿，不知从哪里冒出来，把那几个义子堵在了花园里。

他挨个打了一遍。

打得很笨，胳膊短腿也短，自己也挨了好几下。

但那几个人，再也没敢在徐凤年面前放肆。

后来，老王爷徐骁回来了。

# character: xu_xiao serious right

徐骁：禄山，王府规矩，兄弟之间不许动手。你可知道？

褚禄山垂头，老老实实答：知道。

徐骁：知道还打？

褚禄山：……因为他们欺负凤年了。

# effect: shake

沉默。

徐骁盯着这个笨憨的义子，沉默了很久。

徐骁：去领二十军棍。

# character: chu_lushan loyal left

褚禄山没有求饶，也没有辩解，低头应了一声——

褚禄山：嗯。

# character: xu_fengnian shocked center

小徐凤年当时就急了，扑上去抱住他的腿。

小徐凤年：不要打禄球儿！是我不好！是我先……

褚禄山弯下腰，笑着摸了摸他的头。

褚禄山：凤年，你别说话。禄球儿不疼的。

他没疼。

他撒了谎。

但他一声没吭，把那二十棍领了下来。

# effect: fade

-> memory_training_scene

=== memory_training_scene ===
# scene: memory_training
# bgm: nostalgic
# character: none

【回忆·第三章——偷学武功的那个傍晚】

十二岁那年，徐凤年偷溜去演武场，想偷学老王爷的刀法。

他学得歪歪扭扭，却看得津津有味。

# character: chu_lushan gentle left

褚禄山守在旁边，心里七上八下，生怕老王爷撞见。

褚禄山：世子殿下，您要是真想学，让禄球儿去和老王爷说……

小徐凤年：说什么说，父王根本不会教我的。

褚禄山叹了口气，没再说话。

傍晚的阳光斜斜地照进来，把两个人的影子拉得很长。

一个长，一个胖圆。

# character: xu_fengnian normal center

小徐凤年学到一半，累了，坐到褚禄山旁边，靠着他的肩膀。

小徐凤年：禄球儿，你说我以后会变强吗？

褚禄山：会的。

小徐凤年：你怎么知道？

褚禄山想了想，认认真真地答：

褚禄山：因为您是北凉世子，因为您是徐骁的儿子。但更重要的是——您是您自己。禄球儿相信您。

# character: xu_fengnian sad center

那一刻，小徐凤年没有说话。

只是把头靠得更紧了一些。

# effect: fade

那时的阳光，似乎比现在温暖许多。

-> present_day

// ═══════════════════════════════════════════════════
//  第三幕·现在
// ═══════════════════════════════════════════════════

=== present_day ===
# scene: courtyard
# bgm: melancholy

回忆如潮水般退去。

庭院里，雪还在下。

# character: xu_fengnian normal center
# character: chu_lushan gentle left

两个人都没有说话，但空气里少了几分原来的凝重。

徐凤年：禄球儿。

褚禄山：在。

徐凤年：你还恨我吗？这三年，我没有写信，没有任何消息。

# character: chu_lushan loyal left

褚禄山：禄球儿不恨。

徐凤年：为什么？

褚禄山：因为您回来了。

这个回答简单得近乎天真，却让徐凤年沉默了很久。

* [北凉需要你，也需要我] -> determined_vow
* [谢谢你，一直都在] -> grateful
* [有件事，我需要告诉你] -> secret_confession

// ═══════════════════════════════════════════════════
//  结局分支
// ═══════════════════════════════════════════════════

=== happy_reunion ===
# scene: courtyard

褚禄山的眼眶瞬间红了，泪水却没有阻止他咧嘴大笑。

# character: chu_lushan loyal left

褚禄山：世子殿下……世子殿下……禄球儿……禄球儿就知道……

他激动得语无伦次，两只手抓着徐凤年的肩膀，上下打量，像是要把三年的思念都装进眼睛里。

# character: xu_fengnian normal center

徐凤年被他这副模样看得有些不自在，侧过脸去。

徐凤年：行了，别哭了，成何体统。

褚禄山：嗳，是！嗯……禄球儿不哭……哎不对，禄球儿只是眼睛进雪了……

徐凤年：北凉的雪不往上飘的。

褚禄山：……

他破涕为笑，憨傻得可爱。

徐凤年走上前，拍了拍这个臃肿却可靠的身影，语气比任何时候都要轻松。

徐凤年：走，陪我喝两杯。

褚禄山：好！禄球儿这就去准备！等等，世子殿下，您的酒量……

徐凤年：我的酒量怎么了？

褚禄山：……没什么，禄球儿就是担心您醉了没人扶。

徐凤年：废话，有你在不就行了？

# effect: flash

-> good_ending

// ─────────────────────────────────────────────

=== determined_vow ===
# scene: courtyard_night
# bgm: tension

徐凤年抬起头，目光变得坚定，像是终于从某种沉溺里抬起了头。

# character: xu_fengnian determined center

徐凤年：北凉三十万铁骑的托付，我不会忘。父王用一生撑起的这片土地，我也不会让它塌。

# effect: flash

# character: chu_lushan serious left

褚禄山：世子殿下……

徐凤年：禄球儿，跟着我，苦了你了。这三年，北凉的事，你一个人扛了多少？

褚禄山低头，沉默片刻。

褚禄山：没多少。比起世子殿下走的那条路，禄球儿这里算不得什么。

徐凤年：我知道你在撒谎。

# character: chu_lushan loyal left

褚禄山抬头，咧开嘴，还是那个憨笑。

褚禄山：能跟着世子殿下，是禄球儿这辈子最大的福气。苦不苦的，禄球儿不在乎。

~ trust_level += 2

# character: xu_fengnian determined center

徐凤年：以后的路，还很长。

褚禄山：禄球儿跟着。

-> good_ending

// ─────────────────────────────────────────────

=== grateful ===
# scene: courtyard

徐凤年：谢谢你，禄球儿。一直都在。

这是徐凤年很少说出口的话。

# character: chu_lushan gentle left

褚禄山憨憨地挠了挠头，耳根微微泛红。

褚禄山：世子殿下说哪里话，禄球儿本就该在的。

徐凤年：不是每个人都会选择留下来的。

褚禄山想了想，认真地答：

褚禄山：可禄球儿不是别人。禄球儿是禄球儿。

# character: xu_fengnian normal center

徐凤年轻轻笑了，那是许久未见的笑容，像是久违的阳光，从厚厚的云层后面透出来。

# effect: fade

~ trust_level += 2

-> good_ending

// ─────────────────────────────────────────────

=== secret_confession ===
# scene: courtyard
# bgm: tension

徐凤年的神情变得凝重。

# character: xu_fengnian sad center

徐凤年：禄球儿，这三年，我去江湖，不只是因为父王的安排。

褚禄山没有说话，静静地看着他。

徐凤年：有人想借我的命，换北凉的平安。北凉太大了，大到父王一个人护不住所有的方向。

# character: chu_lushan serious left

褚禄山的神情变了，那份憨傻消散了，剩下的是一种深沉的平静。

褚禄山：世子殿下告诉禄球儿，是要禄球儿做什么吗？

徐凤年：不是。

他抬起头，直视着褚禄山。

徐凤年：是因为……这件事，我只想让你知道。

沉默。

# character: chu_lushan loyal left

褚禄山的眼眶红了。他深吸一口气，点了点头。

褚禄山：禄球儿知道了。

然后，他向前一步，站到了徐凤年的身旁。

褚禄山：禄球儿不会让世子殿下一个人扛着。

徐凤年：这不是你该……

褚禄山：禄球儿知道不该。但禄球儿想。

~ trust_level += 3

# effect: fade

* [让他留下来] -> true_bond
* [命令他离开] -> lonely_resolve

=== true_bond ===
# scene: courtyard_night
# bgm: melancholy

徐凤年没有说话。

但他侧过身，给褚禄山留出了半块石阶。

# character: xu_fengnian normal center
# character: chu_lushan gentle left

两个人就这么并肩坐在风雪里，谁也没有开口。

但有些东西，不需要开口。

-> good_ending

=== lonely_resolve ===
# scene: courtyard_night
# bgm: wind

徐凤年：走吧，禄球儿。有些路，只能我一个人走。

# character: xu_fengnian determined center

褚禄山没有动。

褚禄山：禄球儿走不了。

徐凤年：这是命令。

褚禄山：禄球儿听命令。但禄球儿只能走到院门口。

他转身，走了几步，停住，背对着徐凤年。

# character: chu_lushan loyal left

褚禄山：世子殿下，院门外面禄球儿就不管了。但院子里头，禄球儿还是要守着的。

# effect: fade

那一夜，院门口多了一个臃肿的守夜人。

整整一夜，他没有动。

-> guard_ending

// ═══════════════════════════════════════════════════
//  结局
// ═══════════════════════════════════════════════════

=== good_ending ===
# scene: courtyard_night
# character: none
# bgm: melancholy
# effect: fade

雪渐渐停了，云层散去，露出皎洁的月光。

北凉王府的后院里，两道身影并肩而立——

一个清瘦挺拔，一个圆润憨厚。

风停了。

北凉的夜，破天荒地，宁静。

无论世事如何变迁，无论前路有多少刀光剑影，这份羁绊，不会断。

也不会轻易被辜负。

【好结局·羁绊如故】

-> END

=== sad_but_together_ending ===
# scene: courtyard_night
# character: none
# bgm: melancholy

雪停了，又下了。

两个人都没有回屋，就那么并排坐在台阶上，靠着彼此的肩膀，直到天色渐渐泛白。

没有什么大彻大悟，没有豪言壮语。

只是——

不好，也在一起。

【温情结局·相守于雪夜】

-> END

=== guard_ending ===
# scene: border_wall
# character: none
# bgm: tension
# effect: fade

后来，徐凤年走了。

踏上了那条没有人知道终点的路。

而院门口，始终有一个臃肿的身影，默默守着他离开的方向。

直到他回来的那一天。

褚禄山说：我就知道，世子殿下一定会回来的。

徐凤年说：废话，我说过的话算话。

然后，两个人谁也没再提那个寒夜。

但谁也没有忘记。

【隐线结局·守门人】

-> END

=== sad_ending ===
# scene: courtyard_night
# character: none
# bgm: wind

雪越下越大。

那个汤婆子凉了，徐凤年还是攥着，一直到天亮。

有些话，一旦没有说出口，也许就再也没有机会了。

但有些人，无论你说不说，他都还是在的。

这一点，徐凤年直到很久之后才明白。

那时，雪早就停了。

【遗憾结局·未竟之言】

-> END
