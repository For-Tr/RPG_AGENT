VAR stamina = 100
VAR food = 3
VAR warmth = 50
VAR weather = "cloudy"
VAR morale = 80

-> base_camp

=== base_camp ===
# scene: base_camp
# character: laowu serious left
# character: xiaojie normal right

秦岭塘口村，海拔1750米。清晨的空气冷冽刺骨，远处的云层像铅块一样压在山脊线上。

老吴检查着背包的扣件，眼神有些凝重。

老吴："这天气有点不对劲。鳌太线从来不信眼泪，只认准备。领队，我们再最后确认一次物资吧。"

阿杰则显得很兴奋，不断活动着肩膀。

阿杰："哎呀老吴，别乌鸦嘴了！咱们这次装备都是顶级的，肯定能在大变天前冲过去。"

# bgm: ambient_wind

你需要决定本次行程的核心策略。这将决定你们的负重量和初始状态。

* [重装推进：强调安全]
    ~ food = food + 2
    ~ stamina = stamina - 10
    ~ warmth = warmth + 20
    "安全第一。"我拍了拍背包，"我们多带了两天的高热量食物和备用气罐，还有抓绒内胆。"
    老吴点了点头，似乎松了口气。
    -> start_hiking

* [轻装速穿：强调速度]
    ~ food = food - 1
    ~ stamina = stamina + 10
    ~ warmth = warmth - 10
    "想太多没用，速度才是最好的防御。"我收紧了背包带，"我们只带必需品，要在风暴形成前翻过导航架。"
    阿杰露出了赞许的目光："这就对了！走着！"
    -> start_hiking

* [折中方案：平衡负重]
    "稳扎稳打吧。"
    -> start_hiking

=== start_hiking ===
# scene: mountain_trail
# character: none
# effect: fade

三个小时后，海拔爬升至2800米。

# character: xiaojie panicked right

脚下的碎石路变成了厚厚的积雪。风开始变大了，像刀子一样割着脸。

~ weather = "windy"

阿杰的脚步明显慢了下来，他开始大口喘气。

阿杰："呼...呼...这风怎么这么大。领队，我带的水壶里的水好像快结冰了。"

~ stamina = stamina - 15

前方出现了一个岔路口，GPS信号开始变得断断续续。

* [强制休息并补充热量]
    ~ stamina = stamina + 20
    ~ food = food - 1
    # character: protagonist normal center
    我挥手示意停下："原地休息！生火煮点热水，如果不保持体温，我们会失温的。"
    老吴默默拿出炉头，蓝色的火焰在风中摇曳。
    -> navigation_point

* [无视状态，强行冲顶]
    ~ stamina = stamina - 10
    ~ morale = morale - 10
    "不能停！停下来就冻僵了！"我吼道，"跟上！"
    阿杰踉跄了一下，但没有反驳。
    -> navigation_point

=== navigation_point ===
# scene: cliff_edge
# bgm: storm_intensity
# effect: shake

突然，天空骤然变暗，暴风雪毫无征兆地降临了。能见度瞬间降到了不足五米。

~ weather = "blizzard"

# character: laowu serious left

老吴的声音在风中颤抖："是白毛风！我们要迷路了！"

# character: xiaojie panicked right

阿杰："我的手...没知觉了！领队，我们是不是要死在这里了？"

如果现在不做出正确的决定，很可能就是死亡。

* {stamina > 40} [利用地形图寻找背风处]
    我强迫自己冷静下来，掏出等高线地图："这里的等高线密集，右侧应该有岩石结构。跟我走！"
    ~ warmth = warmth + 10
    -> the_cave

* {stamina <= 40} [体力不支，原地挖掘雪坑]
    "走不动了..."我感到一阵眩晕，"挖雪洞！快！"
    ~ warmth = warmth - 20
    ~ morale = morale - 30
    雪坑只能勉强挡风，但寒冷正在吞噬我们。
    -> bad_ending_hypothermia

* [向山下撤退]
    "撤！这鬼天气没法走了！"
    -> ending_retreat

=== the_cave ===
# scene: cave_shelter
# bgm: cave_drip
# effect: fade

幸运女神眷顾了我们。在风雪最猛烈的时候，我们找到了一个浅浅的岩洞。

# character: none

三个人挤在一起，体温是唯一的火源。

~ stamina = stamina - 5

阿杰瑟瑟发抖，嘴唇发紫。老吴看着仅剩的一点食物。

老吴："这点东西，不够三个人撑到明天。"

这是一个残酷的道德时刻。暴风雪还在外面咆哮，仿佛无数冤魂的哭嚎。

* [平分食物，共度难关]
    ~ food = 0
    ~ morale = morale + 20
    "都在一条命上，吃！"我将最后的巧克力掰成三段。
    我们在黑暗中互相鼓励，等待天明。
    -> ending_rescue

* [自己多吃一点，保存领队体力]
    ~ food = food - 1
    ~ morale = morale - 50
    "我需要体力来探路，我多吃点。"我避开他们的目光。
    阿杰眼中的光黯淡了下去。
    -> ending_selfish

=== bad_ending_hypothermia ===
# scene: cliff_edge
# character: none

失温是不可逆的。

意识开始模糊，我感到困意袭来。在梦里，我看到了温暖的火炉，那是死亡的诱惑。

救援队在三天后发现了被雪覆盖的雪洞，三个人紧紧抱在一起，再也没有醒来。

-> END

=== ending_retreat ===
# scene: base_camp

我们狼狈地撤回了塘口村。

虽然保住了性命，但鳌太线成了我们心中的阴影。阿杰不再提徒步的事，老吴抽着烟，久久不语。

失败也是一种生存的选择。

-> END

=== ending_rescue ===
# scene: helicopter_view
# bgm: rescue_theme

第二天清晨，风雪停歇。

远处传来了直升机的轰鸣声。我们互相搀扶着走出岩洞，挥舞着鲜艳的冲锋衣。

活下来了。

阿杰哭着笑了出来，老吴拍了拍我的肩膀。

老吴："下次...别来了。"

我看着巍峨的秦岭，深知大自然放过我们一马。

-> END

=== ending_selfish ===
# scene: cave_shelter

那一夜格外漫长。

第二天，阿杰陷入了昏迷。救援队赶到时，只有我和老吴还能站立。

虽然活了下来，但我永远失去了作为领队的尊严，也失去了一个朋友。那块巧克力的味道，在嘴里苦了一辈子。

-> END
