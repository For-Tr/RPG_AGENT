-> ch1_start

=== ch1_start ===
# scene: scene_day
阳光猛烈地炙烤着大地，邻居家的草坪上空无一人，只有那种令人不安的死寂。

# character: char_0 panic left
疯狂戴夫：邻居！快醒醒！那些家伙……那些贪婪的步行者来了！

我：戴夫？你在说什么？什么步行者？

# character: char_1 groan right
旁白：篱笆外，一个衣衫褴褛的身影摇摇晃晃地出现，喉咙里发出低沉的嘶吼。

疯狂戴夫：没时间解释了！拿着这个，这是我们需要的一切！

# character: char_2 normal center
旁白：戴夫塞给我一包发光的种子，地上的一株嫩芽似乎正在回应我的呼唤。

# chapter_end: 2
* [种下豌豆射手反击] -> choice_fight
* [躲进屋里锁上门] -> choice_hide

=== choice_fight ===
我：既然是你的发明，希望能派上用场！

旁白：我颤抖着将种子埋入土中，泥土瞬间炸裂，一株豌豆射手破土而出。

# scene: scene_night
旁白：绿色的豌豆像子弹一样射出，精准地击倒了第一个入侵者。
-> ch1_end
=== choice_hide ===
我：这太疯狂了！我要进屋报警！

# scene: scene_roof
旁白：我冲进屋子死死锁上大门，心脏剧烈跳动。

# character: char_1 pound right
旁白：但那沉重的撞击声已经响起，玻璃窗上出现了一道道裂痕。
-> ch1_end
=== ch1_end ===
-> DONE