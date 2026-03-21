VAR game_result = ""
VAR game_data = ""
-> ch1_start
=== ch1_start ===
# scene: hangar
引擎的轰鸣声透过厚重的头盔传来，那是战机起飞前特有的低频震动。
# character: ace serious right
蝰蛇：雷达显示有不明飞行物正在快速接近，雷，你看到了吗？
# character: ace calm left
雷：看到了。信号特征不明……该死，是黑翼中队的伪装信号。
# scene: runway
警报声瞬间撕裂了夜空的宁静，红色的警示灯在驾驶舱内疯狂闪烁。
# character: ace panic right
蝰蛇：这绝对是伏击！我们要被锁定了！怎么办，长机？
我的手指悬在武器发射键上，汗水顺着额头滑落。
# chapter_end: 2
* [全速迎击] -> choice_engage
* [释放干扰弹撤离] -> choice_retreat

=== choice_engage ===
# scene: cockpit
雷：别慌！开启加力燃烧室，冲散他们的阵型！
# character: ace excited right
蝰蛇：这才像样！让我们给他们点颜色看看！
战机如离弦之箭刺破夜幕，机炮的火光瞬间照亮了云层。
-> ch1_end
=== choice_retreat ===
# scene: dogfight
雷：敌众我寡，不要硬拼。立刻释放干扰弹，降低高度！
# character: ace worried right
蝰蛇：明白……正在规避动作，希望能甩掉他们。
机身猛地侧翻，钻入厚重的积雨云中，身后的导弹爆炸声震耳欲聋。
-> ch1_end
=== ch1_end ===
-> DONE

=== ch2_start ===
# scene: dogfight

我猛推油门，引擎爆发出撕裂长空的咆哮。战机如离弦之箭冲向目标，过载将我死死压在座椅上。

雷达上的红点飞速逼近——三架不明战机，呈扇形包抄阵型。

# character: ace focused center
凌风：锁定目标……就是现在！

导弹呼啸而出，在云层中划出致命的白线。

# game: sky_battle difficulty=normal reward=flight_data enemy=三架黑色不明战机 sceneDesc=万米高空云层中的激烈空战，落日余晖染红了天际 theme=sci-fi aviation

{ game_result == "win":
    爆炸的火光在云层间绽放，两架敌机化作碎片。第三架仓皇撤退，拖着黑烟消失在落日方向。
    
    # scene: sunset
    金红色的光芒洒满驾驶舱，仪表盘闪烁着战斗后的余温。
    
    # character: ace relieved center
    凌风：呼……搞定。
    
    通讯器里传来小雪焦急的声音。
    
    # character: mechanic worried left
    小雪：凌风！你的机体损伤率百分之三十七，右翼传感器失效了！快回基地！
    
    我正准备回应，雷达却突然捕捉到一个异常信号——就在我正下方。
    
    一个冰冷的声音切入了我的通讯频道。
    
    # character: shadow cold right
    暗影：不愧是苍穹之翼的王牌，但你的战斗方式……太天真。
    
    下方云层中，一架漆黑的战机缓缓升起，机身上印着一个我从未见过的徽章——一只折断的羽翼。
- else:
    闪避不及，我的机翼被击中，警报声在驾驶舱内疯狂作响。
    
    # scene: cockpit
    红色警示灯将一切染成血色。我咬牙稳住失控的战机。
    
    # character: ace tense center
    凌风：该死……这些家伙是什么来头！
    
    通讯器里传来雷队长的怒吼。
    
    # character: commander urgent right
    雷队长：所有单位注意，敌方有新型战机！凌风，立即撤退！这是命令！
    
    我正要调转机头，一个冰冷的声音却切入了私人频道。
    
    # character: shadow mocking left
    暗影：这就想走了？我还没玩够呢。
    
    一架漆黑的战机从我上方俯冲而下，机炮锁定我的驾驶舱。
}

# chapter_end: 3

* [向暗影发起挑战] -> 2a
* [无视挑衅，返回基地] -> 2b

=== 2a ===
# character: ace determined center
凌风：你算什么东西，也配评价我？

我猛拉操纵杆，战机在空中划出一道凌厉的弧线，直指那架黑色战机。

暗影轻笑，那笑声透着刺骨的寒意。

# character: shadow amused right
暗影：很好……让我看看，你是否配得上那个名号。

双方战机在落日余晖中对峙，引擎的轰鸣如同战鼓。
-> ch2_end
=== 2b ===
# character: ace calm center
凌风：……任务完成，返航。

我没有理会那个挑衅的声音，调转机头朝基地方向飞去。

但暗影的声音依然在通讯器中回荡。

# character: shadow ominous right
暗影：逃跑救不了任何人，凌风。很快，你会明白的……

通讯中断。我握紧操纵杆，不安在胸口蔓延。
-> ch2_end
=== ch2_end ===
-> DONE

=== ch3_start ===
# scene: dogfight

导弹拖着白烟呼啸而出，我猛拉操纵杆，战机以极限角度爬升。G力像一只无形的大手，将我死死按在座椅上。

警报声在驾驶舱内疯狂作响。

雷达屏幕上，红点正以惊人的速度逼近。

# character: ace tense center
锁定目标……该死，这速度不对劲！

我咬紧牙关，汗水渗入眼睛，刺痛难忍。敌方机群散开阵型，像是早有预谋。三架黑色战机呈品字形包抄而来，为首那架机翼上涂着醒目的银色纹路。

是"暗影"。

# character: rival smirk right
暗影：凌风，听说你是基地最有天赋的新人。让我看看你有多少斤两。

他的声音通过公共频道传来，带着毫不掩饰的挑衅。

# game: dogfight difficulty=normal reward=combat_data enemy=暗影驾驶的黑色战机 sceneDesc=黄昏时分的云端空战 theme=military aviation

{ game_result == "win":
    我猛推油门，战机在空中划出一道弧线，死死咬住暗影的六点钟方向。火控系统锁定提示音响起。
    
    # character: ace focused center
    抓住你了！
    
    机炮开火，暗影的战机机翼冒出黑烟，但他仍勉强保持飞行姿态。
    
    # character: rival annoyed right
    暗影：哼，运气不错。但这场游戏才刚刚开始。
    
    他拖着烟尾，向着夕阳方向撤退。
- else:
    剧烈的震动席卷全身，警报灯疯狂闪烁。暗影的机炮擦过我的机翼，失去升力的战机开始下坠。
    
    # character: ace panic center
    可恶……动力系统受损！
    
    # character: rival mocking right
    暗影：就这？真是让人失望。
    
    他的嘲笑声在频道里回荡，随后扬长而去。
}

# scene: sunset

无论如何，这场遭遇战结束了。残阳如血，染红了整片天际。

通讯器里传来雷队长的声音。

# character: commander serious left
雷队长：凌风，立刻返航。我们有麻烦了。

# character: ace confused center
什么情况？

# character: commander grave left
雷队长：基地侦测到不明信号源。有人在内部植入了追踪程序——刚才的伏击不是巧合。

我的心猛然一沉。

# character: mechanic worried right
小雪：队长！我刚检查完凌风的战机……导航系统里确实有一段异常代码！

驾驶舱内陷入死寂。

# character: commander stern left
雷队长：凌风，那段代码的植入时间……是你入职之前。

所有线索指向一个我不愿面对的可能性。

# chapter_end: 4

* [质问小雪代码细节] -> 3a
* [要求雷队长调查内鬼] -> 3b

=== 3a ===
# character: ace serious center
凌风：小雪，那段代码能追踪到来源吗？

# character: mechanic nervous right
小雪：我……我需要更多时间分析。但代码风格很专业，不像是外部入侵。

# character: ace dark center
凌风：意思是，基地内部有人想让我死。

沉默在频道里蔓延。
-> ch3_end
=== 3b ===
# character: ace cold center
凌风：队长，我要知道基地里谁是内鬼。

# character: commander stern left
雷队长：我已经启动内部调查。凌风，在真相查明之前，你最好保持警惕——包括对身边的人。

# character: ace tense center
凌风：……我明白。

这句话的分量，比任何导弹都沉重。
-> ch3_end
=== ch3_end ===
-> DONE

=== ch4_start ===
# scene: cockpit

刺耳的锁定警报在狭窄的驾驶舱内炸响，红色警告灯将一切染成血色。

我猛拉操纵杆，战机剧烈侧翻。一串曳光弹擦着座舱盖掠过，热浪扑面而来。

# character: ace focused center
凌风：想把我打下来？没那么容易！

# scene: dogfight

我推动节流阀，引擎咆哮着冲向那架漆黑的敌机。这是我的挑战——正面交锋，绝不退缩。

双方战机在云层间交错，机炮在空中编织出死亡的网。

# character: rival cold right
暗影：愚蠢的选择，菜鸟。你以为勇气能弥补技术的差距吗？

凌风：闭嘴，让我看看你的真本事！

# game: dogfight difficulty=hard reward=flight_data enemy=暗影王牌飞行员 sceneDesc=万米高空黄昏缠斗，云层间激烈机动 theme=aviation military sunset

{ game_result == "win":
    我咬紧牙关，将战机推至极限。在一次近乎失控的螺旋下降后，我终于抢占了六点钟位置。

    凌风：抓到你了！

    机炮轰鸣，数发炮弹命中暗影的尾翼。黑烟腾起，他的战机动作明显迟滞了。

    # character: rival surprised right
    暗影：这不可能……你！

    凌风：说啊，谁派你来的！

    暗影：哼……今天算你走运。但下次，你不会这么幸运。

    黑影战机拖着烟迹，一个俯冲消失在云层深处。我想要追击，但油量警告灯亮了起来。
-> ch4_aftermath
- else:
    暗影的每一个动作都精准得可怕，仿佛提前预判了我的所有意图。无论我如何变向，他的机炮始终咬在我的身后。

    # character: rival smirk right
    暗影：差距，就是这么明显。

    一串炮弹击中我的左翼，机身剧烈震动。警报声此起彼伏。

    凌风：可恶……！

    暗影：记住这个教训，凌风。在真正的战场上，自负就是死刑判决。

    他的战机从我上方掠过，没有补上最后一击。

    暗影：下次见面，我不会手下留情。

    黑影消失在夕阳的余晖中，只留下我受损的战机和满腔不甘。
-> ch4_aftermath
}

=== ch4_aftermath ===
# scene: sunset

我驾驶着战机返航，夕阳将整个天空燃烧成金红色。那架黑色战机的身影始终在我脑海中挥之不去。

通讯器突然响起急促的提示音。

# character: commander urgent left
雷队长：凌风！立即返航！紧急情况！

凌风：队长？发生什么事了？

# character: commander tense left
雷队长：基地遭遇入侵！不明武装人员突破了外围防线，小雪还在机库里！

凌风：什么？！

# character: mechanic scared left
小雪：凌风……有人闯进来了！他们在找——

通讯突然中断，只剩下一片杂音。

# character: ace angry center
凌风：小雪！小雪！

雷队长：凌风，保持冷静。你的战机状态如何？

我快速扫了一眼仪表盘。油量告急，机体受损，但我不能不管。

# chapter_end: 5

* [不顾一切全速返航] -> 4a
* [请求队长先支援，自己保持航线] -> 4b

=== 4a ===
凌风：我马上回来！撑住！

我推动节流阀，引擎发出不堪重负的嘶吼。管不了那么多了，他们敢动小雪，我就让他们付出代价。
-> ch4_end
=== 4b ===
凌风：队长，我的战机受损，全速返航可能来不及……请您先前往支援！

雷队长：……明白了。你保持安全航线，我会保护好她。

握紧操纵杆的手在颤抖，但我强迫自己冷静下来。冲动只会坏事。
-> ch4_end
=== ch4_end ===
-> DONE