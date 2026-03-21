-> ch1_start

=== ch1_start ===
# scene: scene_0
霓虹灯在积水中破碎成斑斓的光点，酸雨无情地冲刷着新九龙城的钢铁脊梁。
# character: char_0 neutral center
Kai：又是漫长的一夜。
我揉了揉有些发胀的太阳穴，义眼在夜视模式下闪烁着微弱的蓝光。
# character: char_1 serious right
耳后的神经接口突然传来一阵刺痛，一条加密信道强行接入。
Vector：好久不见，Kai。听说你最近手头有点紧？
Vector：我这儿有个活，目标是在荒坂塔的眼皮底下拿一块原型芯片。
# chapter_end: 2
* [答应下来] -> accept_job
* [询问详情] -> ask_detail

=== accept_job ===
# character: char_0 smirk center
Kai：只要信用点到位，我甚至可以去炸议会大厅。
Vector：哼，我就喜欢你这种亡命徒的劲头。
Vector：定金已经打入你的加密账户，详情发给你了。 -> ch1_end

=== ask_detail ===
# character: char_0 serious center
Kai：荒坂塔的防御系统是军用级的，你最好没在坑我。
Vector：放心，我会给你搞到最高权限的伪造ID。
Vector：但这机会只有一次，接还是不接？ -> ch1_end

=== ch1_end ===
-> DONE