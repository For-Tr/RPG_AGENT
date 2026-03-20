# scene: bedroom_awakening
# bgm: tense_ambient

VAR has_honey = false
VAR trust_level = 0

空气中弥漫着令人窒息的霉味，那是我在末世存活了三年最熟悉的气息。

我猛地睁开眼，眼前不是断壁残垣，而是熟悉得有些陌生的天花板。

# character: protagonist panic center

陈默："呼……呼……"

我颤抖着抓起枕边的手机。屏幕亮起，刺眼的日期让我瞳孔骤缩——

那是末日降临的前一天。

# character: protagonist determined center

陈默："我回来了……在那个丧尸潮吞噬城市之前。"

上一世，我直到死才明白，那款名为《熊大快跑》的看似幼稚的手机游戏，其实是上古文明留下的生存图腾。游戏里的道具，竟能具现化为末日的神级装备。

我必须立刻行动。

# character: xiao_ya normal left

门外传来敲门声。

小雅："陈默？你在家吗？我们要不要去漫展？"

是小雅。上一世，她……

我深吸一口气，不能让她察觉异常。

# character: protagonist normal center

陈默："进来吧。"

小雅推门而入，穿着那件我还记得的白色连衣裙。

小雅："你怎么流这么多汗？做噩梦了？"

* ["是的，很可怕的噩梦。"] -> confess_nightmare
* ["没事，只是想起有个急事要去一趟游戏店。"] -> hide_truth

=== confess_nightmare ===

~ trust_level += 1

# character: protagonist normal center

陈默："小雅，听我说，虽然这听起来很疯，但明天……世界会变。"

小雅："哈？你是不是游戏玩多了？"

陈默："相信我。我们要去搞点'装备'。"

-> head_to_store

=== hide_truth ===

# character: protagonist normal center

陈默："没什么。对了，我想去买那个《熊大快跑》的限量周边，你不是一直笑我幼稚吗？"

小雅："本来就是嘛。不过既然你要去，我就陪你吧。"

-> head_to_store

=== head_to_store ===

# scene: game_store
# bgm: urgent_beat
# character: none

我们来到了市中心的桌游店。这里堆满了各种周边，但在角落里，我看到了那个闪闪发光的东西——《熊大快跑》的实体道具盒。

# character: merchant smile right

神秘店主："稀客啊，年轻人。这可是滞销货，没人玩这种过时的手游周边。"

我看了一眼价格标签：500元。那是"蜂蜜恢复药水"的实体兑换卡。

# character: protagonist determined center

陈默："我要了。全部。"

# character: xiao_ya confused left

小雅："陈默？你疯了吗？那是半个月的工资！"

神秘店主眯起眼睛，眼神变得深邃。

神秘店主："有趣……你看得见它们的'价值'？"

* ["我知道这能救命。"] -> buy_items
* ["只是童年情怀。"] -> pretend_nostalgia

=== buy_items ===

~ has_honey = true

陈默："这是'蜂蜜药水'，那是'熊皮护甲'。快点，没时间了。"

我迅速付了钱，将那一盒盒看似塑料玩具的道具塞进背包。

神秘店主："祝你好运，'玩家'。"

-> doom_begins

=== pretend_nostalgia ===

陈默："就是怀旧嘛。"

我只买下了最关键的蜂蜜药水，剩下的钱留作备用。

小雅："真是搞不懂你。"

-> doom_begins

=== doom_begins ===

# scene: city_street_doom
# bgm: chaos_orchestra

走出店门，天空已经变成了诡异的紫红色。街道上的警报声撕心裂肺地响起。

# effect: shake

广播："紧急播报！未知病毒正在扩散，请市民待在家中……"

# character: xiao_ya scared left

小雅："陈、陈默！那是飞机吗？怎么掉下来了！"

一架客机拖着黑烟撞向了远处的大楼，巨大的冲击波震碎了街道的玻璃。

# effect: flash

人群开始尖叫，几个动作僵硬的人影扑倒了路人，撕咬起来。

# character: protagonist determined center

陈默："开始了。小雅，别发呆！"

我一把拉住吓呆的小雅。

一只丧尸注意到了我们，嘶吼着冲了过来。它的速度很快，比普通人快得多。

小雅："啊啊啊！"

陈默："这就是你要相信我的原因。"

我从背包里掏出那个塑料做的"熊大短棍"，上一世我也曾嘲笑它，但现在……

* {has_honey} ["使用'蜂蜜药水'强化自己"] -> use_honey
* ["直接挥舞'熊大短棍'迎击"] -> use_bat

=== use_honey ===

我拧开那个看似装着糖水的塑料瓶，一口气喝下。

瞬间，一股热流涌遍全身。世界在我的眼中变慢了。

# effect: flash

陈默："吼！"

我以一种不可思议的速度冲向丧尸，塑料短棍在接触丧尸头颅的瞬间，爆发出了金色的光芒，如同游戏里的暴击特效。

砰！丧尸飞了出去。

# character: xiao_ya scared left

小雅："你……你刚才……"

陈默："别问。跟紧我，这只是开始。"

-> survival_end

=== use_bat ===

我握紧手中的塑料玩具，心中默念：这可是+10攻击力的神器啊！

挥动间，塑料棒竟然发出了破风声。

砰！

丧尸被打退了几步，但并没有死。它再次扑来，抓伤了我的手臂。

# character: protagonist panic center

陈默："该死，攻击力不够吗？"

我咬牙一脚踹开它，拉着小雅狂奔。

-> injured_end

=== survival_end ===

# character: none

我们在混乱的街道上狂奔。我知道，只要手里有这些道具，我就能在这个崩坏的世界里建立起一座堡垒。

陈默："小雅，欢迎来到《熊大快跑》的公测服。"

小雅虽然害怕，但紧紧抓着我的衣角。

小雅："既然你说这是游戏……那我们要通关吗？"

陈默："通关，并且活下去。"

-> END

=== injured_end ===

# character: none

手臂传来的剧痛提醒我，现实没有读档那么简单。

陈默："快跑！往小巷里跑！"

虽然开局不利，但我手里还有地图，还有重生记忆。

只要活着，就有希望。

-> END
