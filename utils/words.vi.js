// 越南语词库（数据文件；由 utils/words.js 按语种懒加载）
// 字段：id / word 词形 / phonetic 音标 / meaning 释义 / example 例句 / exampleCn 例句中文 / category 类别
// 音标用近似 IPA（方括号内）；越南语六个声调靠音频听，书写上的声调符号已在词形里。
// 列式编码（第二十四轮 S24-11）：键名只写一次，值按行排成数组。
// 旧的「每行都写一遍键名」写法在 8 个数据文件上合计多占 108KB。
// 对外仍是 { words: [...] }，hydrate 后与旧写法逐字段相等。
const K = ["id","word","phonetic","meaning","example","exampleCn","category"]
const R = [
  ["vi_001","xin chào","[sin caːw]","你好","Xin chào, rất vui được gặp bạn.","你好，很高兴认识你。","问候"],
  ["vi_002","cảm ơn","[kam ɤn]","谢谢","Cảm ơn bạn rất nhiều.","非常感谢你。","问候"],
  ["vi_003","tạm biệt","[taːm ɓiət]","再见","Tạm biệt, hẹn gặp lại.","再见，回头见。","问候"],
  ["vi_004","chào buổi sáng","[caːw ɓuəj saːŋ]","早上好","Chào buổi sáng, hôm nay trời đẹp.","早上好，今天天气不错。","问候"],
  ["vi_005","chào buổi tối","[caːw ɓuəj toj]","晚上好","Chào buổi tối, bạn khỏe không?","晚上好，你好吗？","问候"],
  ["vi_006","xin lỗi","[sin loj]","对不起；抱歉","Xin lỗi, tôi đến muộn.","抱歉，我来晚了。","问候"],
  ["vi_007","không có gì","[xoŋ kɔ ɣi]","不客气；没什么","Không có gì, đó là việc nên làm.","不客气，这是应该的。","问候"],
  ["vi_008","rất vui được gặp bạn","[zət vuj ɗɨək ɣəp ɓaːn]","很高兴认识你","Rất vui được gặp bạn ở đây.","很高兴在这里认识你。","问候"],
  ["vi_009","bạn","[ɓaːn]","你；朋友","Bạn tên là gì?","你叫什么名字？","日常"],
  ["vi_010","tôi","[toj]","我","Tôi là người Trung Quốc.","我是中国人。","日常"],
  ["vi_011","chúng tôi","[cuŋ toj]","我们","Chúng tôi học tiếng Việt.","我们学越南语。","日常"],
  ["vi_012","gia đình","[za ɗiŋ]","家庭","Gia đình tôi có bốn người.","我家有四口人。","家庭"],
  ["vi_013","bạn bè","[ɓaːn ɓɛ]","朋友","Bạn bè tôi rất tốt.","我的朋友们很好。","社交"],
  ["vi_014","nhà","[ɲaː]","家","Tôi về nhà lúc sáu giờ.","我六点回家。","日常"],
  ["vi_015","nước","[nɨək]","水；国家","Cho tôi một cốc nước.","给我一杯水。","日常"],
  ["vi_016","cơm","[kɤm]","米饭","Tôi ăn cơm mỗi ngày.","我每天吃米饭。","食物"],
  ["vi_017","tiền","[tiən]","钱","Cái này bao nhiêu tiền?","这个多少钱？","日常"],
  ["vi_018","thời gian","[tʰəːj zan]","时间","Tôi không có thời gian.","我没有时间。","时间"],
  ["vi_019","ngày","[ŋaj]","天；日期","Hôm nay là ngày đẹp.","今天是好日子。","时间"],
  ["vi_020","hôm nay","[hom naj]","今天","Hôm nay tôi nghỉ.","今天我休息。","时间"],
  ["vi_021","phở","[fɤ]","越南河粉","Tôi muốn một bát phở.","我要一碗河粉。","食物"],
  ["vi_022","bánh mì","[ɓaɲ mi]","法棍面包；越南三明治","Bánh mì ở đây rất ngon.","这里的面包很好吃。","食物"],
  ["vi_023","cà phê","[ka fe]","咖啡","Cho tôi một cà phê sữa.","给我一杯奶咖啡。","食物"],
  ["vi_024","trà","[caː]","茶","Bạn uống trà hay cà phê?","你喝茶还是咖啡？","食物"],
  ["vi_025","bia","[ɓiə]","啤酒","Một chai bia, làm ơn.","一瓶啤酒，谢谢。","食物"],
  ["vi_026","thịt","[tʰit]","肉","Tôi không ăn thịt bò.","我不吃牛肉。","食物"],
  ["vi_027","cá","[kaː]","鱼","Cá này rất tươi.","这条鱼很新鲜。","食物"],
  ["vi_028","rau","[zaw]","蔬菜","Ăn nhiều rau rất tốt.","多吃蔬菜很好。","食物"],
  ["vi_029","một","[mot]","一","Tôi có một con mèo.","我有一只猫。","数字"],
  ["vi_030","hai","[haj]","二","Hai người bạn của tôi.","我的两个朋友。","数字"],
  ["vi_031","ba","[ɓaː]","三","Ba giờ chiều họp.","下午三点开会。","数字"],
  ["vi_032","bốn","[ɓon]","四","Nhà tôi có bốn người.","我家有四个人。","数字"],
  ["vi_033","năm","[nam]","五；年","Năm phút nữa thôi.","还有五分钟。","数字"],
  ["vi_034","sáu","[saw]","六","Tôi dậy lúc sáu giờ.","我六点起床。","数字"],
  ["vi_035","bảy","[ɓaj]","七","Bảy ngày một tuần.","一周七天。","数字"],
  ["vi_036","mười","[mɨəj]","十","Mười nghìn đồng.","一万盾。","数字"],
  ["vi_037","hôm qua","[hom kwa]","昨天","Hôm qua tôi đi Hà Nội.","昨天我去了河内。","时间"],
  ["vi_038","ngày mai","[ŋaj maj]","明天","Ngày mai chúng ta gặp nhau.","我们明天见。","时间"],
  ["vi_039","buổi sáng","[ɓuəj saːŋ]","早上","Buổi sáng tôi chạy bộ.","早上我跑步。","时间"],
  ["vi_040","buổi chiều","[ɓuəj ciəw]","下午","Buổi chiều tôi làm việc.","下午我工作。","时间"],
  ["vi_041","bây giờ","[ɓəj zɤ]","现在","Bây giờ mấy giờ?","现在几点？","时间"],
  ["vi_042","tuần","[tuən]","周；星期","Tuần sau tôi đi du lịch.","下周我去旅行。","时间"],
  ["vi_043","ăn","[an]","吃","Bạn ăn gì chưa?","你吃饭了吗？","动词"],
  ["vi_044","uống","[uəŋ]","喝","Tôi uống nước mỗi sáng.","我每天早上喝水。","动词"],
  ["vi_045","đi","[ɗi]","去；走","Tôi đi làm bằng xe buýt.","我坐公交上班。","动词"],
  ["vi_046","đến","[ɗen]","到达","Tôi đến lúc tám giờ.","我八点到。","动词"],
  ["vi_047","xem","[sɛm]","看","Chúng ta xem phim nhé?","我们看电影吧？","动词"],
  ["vi_048","nghe","[ŋɛ]","听","Tôi nghe nhạc mỗi tối.","我每晚听音乐。","动词"],
  ["vi_049","nói","[nɔj]","说","Bạn nói chậm một chút.","你说慢一点。","动词"],
  ["vi_050","học","[hɔk]","学习","Tôi học tiếng Việt ba tháng rồi.","我学越南语三个月了。","动词"],
  ["vi_051","làm","[laːm]","做；工作","Bạn làm nghề gì?","你做什么工作？","动词"],
  ["vi_052","mua","[muə]","买","Tôi muốn mua vé.","我想买票。","动词"],
  ["vi_053","bán","[ɓaːn]","卖","Ở đây có bán trà không?","这里有卖茶吗？","动词"],
  ["vi_054","hiểu","[hiəw]","明白","Tôi không hiểu câu này.","我不懂这句话。","动词"],
  ["vi_055","sân bay","[sən ɓaj]","机场","Sân bay ở đâu?","机场在哪？","旅行"],
  ["vi_056","khách sạn","[xac saːn]","酒店","Tôi đã đặt khách sạn.","我订了酒店。","旅行"],
  ["vi_057","nhà ga","[ɲa ɣaː]","火车站","Nhà ga cách đây xa không?","火车站离这里远吗？","旅行"],
  ["vi_058","vé","[vɛ]","票","Vé tàu giá bao nhiêu?","火车票多少钱？","旅行"],
  ["vi_059","bản đồ","[ɓaːn ɗo]","地图","Bạn có bản đồ không?","你有地图吗？","旅行"],
  ["vi_060","đường","[ɗɨəŋ]","路；街道","Đường này đi đến chợ.","这条路去市场。","交通"],
  ["vi_061","xe buýt","[sɛ ɓwit]","公交车","Xe buýt số mấy?","几路公交？","交通"],
  ["vi_062","taxi","[tak si]","出租车","Đi taxi mất bao lâu?","打车要多久？","交通"],
  ["vi_063","nhà hàng","[ɲa haːŋ]","餐厅","Nhà hàng này nổi tiếng.","这家餐厅很有名。","饮食"],
  ["vi_064","thực đơn","[tʰɨk ɗɤn]","菜单","Cho tôi xem thực đơn.","给我看菜单。","饮食"],
  ["vi_065","ngon","[ŋɔn]","好吃","Món này rất ngon.","这道菜很好吃。","饮食"],
  ["vi_066","cay","[kaj]","辣","Món này có cay không?","这个辣吗？","饮食"],
  ["vi_067","ngọt","[ŋɔt]","甜","Cà phê này hơi ngọt.","这咖啡有点甜。","饮食"],
  ["vi_068","mặn","[man]","咸","Canh hơi mặn.","汤有点咸。","饮食"],
  ["vi_069","tính tiền","[tin tiən]","结账","Làm ơn tính tiền.","请结账。","饮食"],
  ["vi_070","nước mắm","[nɨək mam]","鱼露","Phở ăn với nước mắm.","河粉配鱼露吃。","饮食"],
  ["vi_071","bệnh viện","[ɓeɲ viən]","医院","Bệnh viện gần đây không?","附近有医院吗？","健康"],
  ["vi_072","thuốc","[tʰuək]","药","Tôi cần mua thuốc.","我要买药。","健康"],
  ["vi_073","đau đầu","[ɗaw ɗəw]","头疼","Hôm nay tôi đau đầu.","今天我头疼。","健康"],
  ["vi_074","sốt","[sot]","发烧","Bạn bị sốt à?","你发烧了吗？","健康"],
  ["vi_075","bác sĩ","[ɓac si]","医生","Tôi muốn gặp bác sĩ.","我想看医生。","健康"],
  ["vi_076","công việc","[koŋ viək]","工作","Công việc hôm nay bận.","今天工作忙。","工作"],
  ["vi_077","văn phòng","[van fɔŋ]","办公室","Văn phòng ở tầng ba.","办公室在三楼。","工作"],
  ["vi_078","cuộc họp","[kuək hɔp]","会议","Cuộc họp bắt đầu lúc chín giờ.","会议九点开始。","工作"],
  ["vi_079","đồng nghiệp","[ɗoŋ ŋiəp]","同事","Đồng nghiệp của tôi rất thân thiện.","我的同事很友好。","工作"],
  ["vi_080","nghỉ phép","[ŋi fɛp]","请假","Mai tôi xin nghỉ phép.","明天我请假。","工作"]
]

// 把列式数据还原成对象数组：对外与旧的 `[{ id, word, ... }]` 逐字段相等，键序也一致
function hydrate() {
  const n = R.length, out = new Array(n)
  for (let i = 0; i < n; i++) {
    const r = R[i], o = {}
    for (let j = 0; j < K.length; j++) o[K[j]] = r[j]
    out[i] = o
  }
  return out
}
const words = hydrate()

module.exports = { words }
