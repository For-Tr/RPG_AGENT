VAR game_result = ""
VAR game_data = ""
-> ch1_start
=== ch1_start ===
# scene: prologue
夜之城的霓虹在脚下汇聚成一片肮脏的光海，全息广告牌的噪点在雨中闪烁。
# character: lucy sad right
我站在高楼边缘，雨水顺着义体接口流下，带来一丝虚假的刺痛感。
旁边那个穿着红白夹克的女孩正望着天空，眼神空洞得像是在寻找什么。
那是露西。在这个该死的世界里，她是唯一的真实。
Lucy：又是这种天气……在这个城市，连雨水都带着铁锈味。
她似乎察觉到了我的视线，转过头，红白色的光学义眼微微亮起。
我深吸一口气，肺部充满了机油的气息。脑海中闪过无数个结局，但这一次，我绝不会让悲剧重演。
Lucy：怎么了？大卫……你的表情很奇怪。
她的声音带着一丝不易察觉的颤抖，似乎在害怕打破这片刻的宁静。
# chapter_end: 2
* [紧紧握住她的手] 没什么，只是觉得今晚的月亮很美。 -> choice_hold_hand
* [看向远处的荒坂塔] 我在想，我们要怎么活下去。 -> choice_survive

=== choice_hold_hand ===
# character: lucy blush right
我伸出手，紧紧握住了她冰凉的手掌。
我：只要我们还在一起，就能去任何地方。哪怕是月球。
露西愣了一下，随后嘴角勾起一抹极淡的微笑，手指轻轻回扣。
Lucy：笨蛋……那是很远的地方啊。
-> ch1_end
=== choice_survive ===
# character: lucy serious right
我移开视线，盯着远处那个庞然大物，它是这座城市的毒瘤，也是欲望的源泉。
我：如果不干一票大的，我们永远只能在这个泥潭里打滚。
露西的眼神瞬间冷了下来，她抽回了看向月亮的目光。
Lucy：也是。这就是夜之城的生活方式。
-> ch1_end
=== ch1_end ===
-> DONE

=== ch2_start ===
# scene: moon_vedge

露西的手指冰凉，却在我的掌心渐渐回暖。月光透过穹顶的玻璃洒落，在她银白色的发丝上勾勒出一圈柔和的光晕。

# character: lucy surprised center
露西：你……

她的眼眸微微睁大，瞳孔中倒映着满天星河，像是不敢相信这真实的触碰。

# character: lucy tender center
露西：……我以为你会放手。

我收紧了力道，感受着她手心的纹路。这片月球废墟中，我们是彼此唯一的温度。

露西：你知道吗，在新东京的这些年，我从未想过会有人愿意握住我的手。

她低下头，声音变得很轻。

露西：毕竟……我是被制造出来的。

# character: lucy sad center
露西：他们叫我"月球之女"，可我连自己是什么都不确定。

她的肩膀微微颤抖。我正想开口，手腕上的通讯器突然震动起来。

# character: maine angry center
缅因：喂！你们两个还在那里卿卿我我吗？我们有麻烦了！

# scene: hideout

全息投影在昏暗的房间里闪烁，缅因的胡茬上沾着咖啡渍，显然已经熬夜很久了。

# character: maine serious center
缅因：荒坂的侦察无人机发现了这个区域的异常信号。他们正在缩小搜索范围。

# character: kiwi worried left
奇异果：我试着入侵了他们的系统，但防火墙太强了。他们用的是军用级加密。

# character: rebecca angry right
丽贝卡：那就直接打爆他们的狗头！

# character: falco serious left
法尔科：这次不一样。来的不只是普通的搜查队。

他调出一份资料，屏幕上出现一个穿着黑色作战服的身影。

# character: falco serious left
法尔科：荒坂派出了"清道夫"——专门处理逃跑的实验体。

# character: lucy terrified center
露西的脸色瞬间变得苍白。

露西：清道夫……他们找到了我。

# character: maine serious center
缅因：听好了，我们有两个选择。第一，我们主动出击，趁他们还没完全包围这里，夺取荒坂在月球的通讯塔，把露西的数据传输出去——那样全世界都会知道真相。

# character: rebecca excited right
丽贝卡：听起来很带劲！

# character: kiwi worried left
奇异果：可是通讯塔的防御系统……

缅因举起手打断了她。

# character: maine serious center
缅因：第二个选择——我们护送露西到秘密飞船发射点，直接离开月球。但那条路上埋伏着大量敌人。

露西的手不自觉地抓紧了我的衣角。

# character: lucy determined center
露西：我不想再逃了。

她抬起头，眼中的恐惧逐渐被某种坚定取代。

露西：我想让所有人知道……我也是一个"人"。

就在这时，警报声骤然响起。红色的警示灯疯狂闪烁。

# character: kiwi panicked left
奇异果：他们来了！比预计的更快！

# character: falco alert left
法尔科：外围防线已经被突破！三分钟内就会到达这里！

# character: maine alert center
缅因：没时间讨论了！必须现在做决定！

窗外，无人机群如同蝗虫般遮蔽了月色。更远处，几个黑色身影正快速逼近。

# character: rebecca ready right
丽贝卡：让我先去热热身！

她举起双枪，眼中燃烧着战意。

# game: moon_ambush difficulty=normal reward=intel enemy=荒坂清道夫先锋 sceneDesc=月球废弃基地外围，警报红光闪烁，无人机群盘旋 theme=cyberpunk noir

{ game_result == "win":
    # character: rebecca excited right
    丽贝卡：哈！看到没？小菜一碟！
    
    我从倒下的清道夫身上搜出了一份加密文件。
    
    # character: kiwi surprised left
    奇异果：等等……那是……
    
    她快速敲击着便携终端。
    
    # character: kiwi worried left
    奇异果：这份文件显示，荒坂的真正目标不只是露西。他们在找一个叫"月球遗物"的东西——而露西是打开它的钥匙。
    
    # character: lucy shocked center
    露西：月球……遗物？
- else:
    # character: falco injured left
    法尔科：撤……快撤！
    
    我们狼狈地退回掩体后。丽贝卡的肩膀中了一枪，鲜血染红了她的外套。
    
    # character: kiwi panicked left
    奇异果：更多敌人正在靠近！我们撑不了多久！
    
    # character: lucy guilty center
    露西：都是因为我……我不该连累你们……
}

缅因砸了一下墙壁。

# character: maine angry center
缅因：够了！现在不是自怨自艾的时候！

他转向我，目光炯炯。

# character: maine serious center
缅因：你——你从一开始就跟露西有某种联系。你做决定。我们是冲向通讯塔揭露真相，还是杀出一条血路送露西离开？

露西看向我，她的眼中交织着期待与不安。月光从破碎的穹顶洒落，照亮了她半边脸庞。

这个选择，将决定我们所有人的命运。

# chapter_end: 3

* [冲向通讯塔——让世界听到真相] -> tower_path
* [护送露西撤离——活着才有希望] -> escape_path

=== tower_path ===
# character: lucy determined center
露西：你愿意……陪我一起去吗？

她深吸一口气，握紧了拳头。

露西：那就走吧。不管结局如何，至少我们尝试过。

# character: rebecca excited right
丽贝卡：终于能大干一场了！

缅因露出了满意的笑容。

# character: maine serious center
缅因：所有人，检查装备。五分钟后出发。
-> ch2_end
=== escape_path ===
# character: lucy relieved center
露西：你选择……保护我？

她的眼眶微微泛红，嘴角却浮现出一丝苦涩的笑容。

露西：谢谢。但是……如果真的无法逃脱，请答应我一件事。

她直视着我的眼睛。

露西：不要让他们把我活着带回去。

# character: maine alert center
缅因：出发！去发射点的路线我已经标记好了。所有人保持警惕！
-> ch2_end
=== ch2_end ===
-> DONE

=== ch3_start ===
# scene: moon_vedge

指尖传来的温度让露西微微一怔。月光映照下，她眼底的月尘装置闪烁着蓝色的微光，像是深海中浮动的浮游生物。

# character: lucy blush center

露西：……你真的总是这样。

她的手指轻轻收紧，回握住了我的手。

露西：明明知道前面是悬崖，还是要往前走。

那片刻的沉默不再令人窒息。月尘在我们周围缓缓飘浮，像是某种无声的见证。但这份宁静很快被耳麦中传来的杂音打破。

# character: maine normal left

缅因：（通讯频道）喂，你们两个还在月球边缘浪漫呢？公司的人已经锁定我们的信号了。

露西的表情瞬间冷了下来。

# character: lucy serious center

露西：位置暴露了……

缅因：（通讯频道）丽贝卡和奇异果已经在撤离点等着了。法尔科的车停在B区出口，你们有五分钟。

我松开露西的手，她却依然保持着那个姿势站了一秒，然后转身面向出口的方向。

露西：走吧。活下去……才有以后。

# scene: hideout

我们穿过废弃的维护通道，霓虹灯管在头顶闪烁不定。空气中弥漫着机油和锈蚀的气味。

# character: kiwi worried right

奇异果：你们终于来了。我刚才黑进了荒坂的监控系统，情况不太妙。

# character: rebecca annoyed left

丽贝卡：别废话了，他们派出了多少人来追？

奇异果：三个小队，还有……一个高级特工。

露西的瞳孔微微收缩。

# character: lucy alarmed center

露西：是那个银色手臂的家伙……

缅因从监控屏幕前转过身，神色凝重。

# character: maine serious left

缅因：我们的情报被泄露了。这次任务从一开始就是个陷阱。

房间里的气氛骤然紧绷。丽贝卡握紧了手中的武器，法尔科沉默地检查着弹夹。

缅因：但那个数据……我们必须要带出去。

露西看向我，眼神中带着我从未见过的复杂情绪。

# character: lucy sad center

露西：你明白这意味着什么，对吧？

她没有说下去，但我知道她在问什么——如果任务和我的安全只能选一个，她会怎么选？

外面传来脚步声，整齐而沉重。公司的人已经包围了这里。

# character: falco tense right

法尔科：没时间了。正门和后门都被堵死了，只有通风管道能通往地下停车场。

缅因：那我们就杀出去。

# character: rebecca excited left

丽贝卡：终于可以大干一场了！

# game: battle difficulty=normal reward=intel enemy=荒坂精英小队 sceneDesc=废弃赛博朋克藏身处，霓虹灯闪烁，管道蒸汽弥漫 theme=cyberpunk noir

{ game_result == "win":
    # character: maine relieved left
    缅因：干得漂亮！奇异果，快下载那个特工身上的数据！
    
    奇异果的手指在虚拟键盘上飞速敲击，数据流在她眼中的界面滚动。
    
    # character: kiwi shocked right
    奇异果：等等……这个数据的内容是……
    
    她猛地抬头，脸色苍白。
    
    奇异果：是关于露西的。
    
    露西的身体瞬间僵硬了。
    
    # character: lucy terrified center
    露西：什么……？
}
- else:
    # character: maine injured left
    缅因：该死，撤退！先撤到地下室！
    
    # character: lucy worried center
    露西抓住我的手臂，把我拉向通道深处。
    
    露西：别管任务了，先活下去！
}

# scene: confrontation

地下停车场昏暗潮湿，应急灯投下血红色的光芒。我们的脚步声在空旷的空间里回荡。

但当我们冲到出口时，一个人影挡在了那里。

银色的机械手臂在黑暗中泛着冷光。那个传说中的特工——亚当·重锤，正静静地看着我们。

# character: falco terrified right

法尔科：是他……

露西下意识地后退了一步，她的呼吸变得急促而不稳。

# character: lucy trembling center

露西：不……不是现在……

缅因举起武器，挡在了我们面前。

# character: maine determined left

缅因：你们先走。我来拖住他。

露西：缅因，你——

缅因：这是命令，露西。带他们走。

亚当·重锤发出一声低沉的笑声。

亚当·重锤：逃跑是没有意义的。你们已经被标记了。

他的目光扫过我们每一个人，最后停留在露西身上。

亚当·重锤：尤其是你，月球女孩。公司对你很感兴趣。

# chapter_end: 4

* [阻止缅因，一起战斗] -> 3a
* [听从命令，带着露西逃离] -> 3b

=== 3a ===
我冲上前去，站在缅因身边。

缅因：你这个蠢货……！

露西的眼眶红了，但她没有再说什么，只是握紧了拳头站在我身旁。

露西：如果要死的话……至少要在一起。

亚当·重锤歪了歪头，似乎对我们的选择感到一丝有趣。

亚当·重锤：有趣。那就让我看看，你们能坚持多久。
-> ch3_end
=== 3b ===
我抓住露西的手腕，开始向后撤退。

露西：等等——缅因——！

她的声音带着哭腔，但我知道留下来只会让缅因的牺牲变得毫无意义。

法尔科和丽贝卡已经打开了侧门。奇异果最后回头看了一眼，眼中闪过一丝痛苦。

缅因的怒吼声在我们身后响起，紧接着是金属碰撞的轰鸣。

我们逃进了夜色中，但我知道，有些东西永远留在了那个地下室里。
-> ch3_end
=== ch3_end ===
-> DONE