// 越南语口语素材：句子跟读 + 情景对话（自动拆分自 sentences.js，改内容直接改这里）
// 每条句子：{ id, text, cn, scene, level }；每组对话：{ id, scene, level, lines: [{ id, role, text, cn }] }

// 句子用列式编码（第二十四轮 S24-11），对话条数少、结构嵌套，仍按对象写。
// 对外仍是 { sentences: [...], dialogues: [...] }。
const K = ["id","text","cn","scene","level"]
const R = [
  ["vs001","Xin chào, tôi tên là Lý Minh.","你好，我叫李明。","自我介绍","A1"],
  ["vs002","Rất vui được gặp bạn.","很高兴认识你。","自我介绍","A1"],
  ["vs003","Tôi đến từ Trung Quốc.","我来自中国。","自我介绍","A1"],
  ["vs004","Tôi đang học tiếng Việt.","我在学越南语。","自我介绍","A1"],
  ["vs005","Tôi học tiếng Việt được ba tháng.","我学越南语三个月了。","自我介绍","A2"],
  ["vs006","Hôm nay trời đẹp quá.","今天天气真好。","日常闲聊","A1"],
  ["vs007","Cuối tuần bạn làm gì?","周末你做什么？","日常闲聊","A1"],
  ["vs008","Chúng ta đi uống cà phê nhé.","我们去喝咖啡吧。","日常闲聊","A2"],
  ["vs009","Dạo này bạn có bận không?","最近你忙吗？","日常闲聊","A2"],
  ["vs010","Hẹn gặp lại ngày mai.","明天见。","日常闲聊","A1"],
  ["vs011","Cho tôi một bát phở.","给我一碗河粉。","点餐","A1"],
  ["vs012","Cho tôi xem thực đơn.","给我看一下菜单。","点餐","A1"],
  ["vs013","Món này có cay không?","这道菜辣吗？","点餐","A1"],
  ["vs014","Làm ơn tính tiền cho tôi.","请给我结账。","点餐","A2"],
  ["vs015","Cái này bao nhiêu tiền?","这个多少钱？","购物","A1"],
  ["vs016","Đắt quá, bớt một chút được không?","太贵了，能便宜一点吗？","购物","A2"],
  ["vs017","Tôi lấy cái này.","我要这个。","购物","A1"],
  ["vs018","Có màu khác không?","有别的颜色吗？","购物","A2"],
  ["vs019","Xin lỗi, nhà ga ở đâu?","不好意思，车站在哪里？","问路","A1"],
  ["vs020","Đi thẳng rồi rẽ trái.","直走然后左转。","问路","A1"],
  ["vs021","Chỗ này cách trung tâm bao xa?","这里离市中心多远？","问路","A2"],
  ["vs022","Bạn có thể nói chậm hơn không?","你能说慢一点吗？","沟通澄清","A2"],
  ["vs023","Xin lỗi, tôi không hiểu.","抱歉，我不懂。","沟通澄清","A1"],
  ["vs024","Bạn nói lại lần nữa được không?","你能再说一遍吗？","沟通澄清","A2"],
  ["vs025","Cảm ơn bạn rất nhiều.","非常感谢你。","表达感谢","A1"],
  ["vs026","Không có gì, đó là việc nên làm.","不客气，这是应该的。","表达感谢","A1"],
  ["vs027","Theo tôi, kế hoạch này hợp lý.","我认为这个计划合理。","表达观点","A2"],
  ["vs028","Tôi nghĩ chúng ta cần thêm thời gian.","我觉得我们需要更多时间。","表达观点","A2"],
  ["vs029","Buổi sáng tôi thường chạy bộ.","早上我通常跑步。","生活习惯","A2"],
  ["vs030","Tôi dậy lúc sáu giờ mỗi ngày.","我每天六点起床。","生活习惯","A1"],
  ["vs031","Tối nào tôi cũng đọc sách.","我每晚都看书。","生活习惯","A2"],
  ["vs032","Cuộc họp bắt đầu lúc chín giờ.","会议九点开始。","工作沟通","A1"],
  ["vs033","Tôi sẽ gửi tài liệu cho bạn tối nay.","我今晚把资料发给你。","工作沟通","A2"],
  ["vs034","Ngày mai tôi xin nghỉ phép.","明天我请假。","工作沟通","A2"],
  ["vs035","Tôi muốn đặt một phòng.","我想订一间房。","出行","A2"],
  ["vs036","Chuyến bay mấy giờ khởi hành?","航班几点起飞？","出行","A2"],
  ["vs037","Cho tôi mua hai vé.","我买两张票。","出行","A1"],
  ["vs038","Mai tôi sẽ đến muộn một chút.","明天我会稍微晚到一点。","日常求助","A2"],
  ["vs039","Tôi bị sốt và đau đầu.","我发烧而且头疼。","看医生","A1"],
  ["vs040","Bạn có thể giúp tôi một chút không?","你能帮我一下吗？","日常求助","A1"],
  ["vs041","Tôi có hẹn lúc ba giờ chiều.","我下午三点有约。","时间约定","A1"],
  ["vs042","Hôm nay là thứ mấy?","今天星期几？","时间约定","A2"],
  ["vs043","Bây giờ là mấy giờ?","现在几点了？","时间约定","A1"],
  ["vs044","Tôi sẽ đến đó trong mười lăm phút.","我十五分钟后到那儿。","时间约定","A2"],
  ["vs045","Trời mưa to, nhớ mang áo mưa nhé.","雨很大，记得带雨衣。","天气","A2"],
  ["vs046","Mùa này Hà Nội thường có sương mù vào buổi sáng.","这个季节河内早上常有雾。","天气","B1"],
  ["vs047","Gia đình tôi có bốn người.","我家有四口人。","家庭","A1"],
  ["vs048","Mẹ tôi nấu ăn rất ngon.","我妈妈做饭很好吃。","家庭","A2"],
  ["vs049","Anh trai tôi đang làm việc ở Thành phố Hồ Chí Minh.","我哥哥在胡志明市工作。","家庭","B1"],
  ["vs050","Tôi bị đau bụng từ sáng.","我从早上开始肚子疼。","看医生","A2"],
  ["vs051","Bác sĩ dặn tôi uống nhiều nước.","医生嘱咐我多喝水。","看医生","A2"],
  ["vs052","Tôi cố gắng ngủ đủ tám tiếng mỗi ngày.","我尽量每天睡够八小时。","健康","B1"],
  ["vs053","Tôi không ăn được đồ cay.","我不能吃辣的。","饮食","A1"],
  ["vs054","Tôi thích uống cà phê sữa đá.","我喜欢喝冰奶咖啡。","饮食","A2"],
  ["vs055","Ở Việt Nam, bữa ăn thường có canh và rau sống.","在越南，一顿饭常有汤和生菜。","饮食","B1"],
  ["vs056","Làm ơn gọi giúp tôi một chiếc taxi.","请帮我叫一辆出租车。","交通","A2"],
  ["vs057","Xe buýt này có đi đến sân bay không?","这路公交到机场吗？","交通","A1"],
  ["vs058","Kẹt xe giờ cao điểm khiến tôi đến muộn.","高峰期堵车让我迟到了。","交通","B1"],
  ["vs059","Tôi muốn đổi một ít tiền Việt.","我想换一些越南盾。","银行","A2"],
  ["vs060","Tôi cần gửi bưu phẩm này đi Trung Quốc.","我要把这个包裹寄到中国。","邮局","B1"],
  ["vs061","Phòng này có máy lạnh không?","这间房有空调吗？","住宿","A2"],
  ["vs062","Tiền điện và tiền nước tính riêng hay gồm trong giá thuê?","水电费另算还是含在房租里？","住宿","B1"],
  ["vs063","Từ này nghĩa là gì?","这个词是什么意思？","学习","A1"],
  ["vs064","Bạn viết lại giúp tôi được không?","你能帮我写一遍吗？","学习","A2"],
  ["vs065","Tôi học tiếng Việt mỗi tối khoảng một tiếng.","我每晚学大约一小时越南语。","学习","B1"],
  ["vs066","Tôi đã nhận được email của bạn.","我收到你的邮件了。","工作沟通","A2"],
  ["vs067","Xin lỗi, tôi cần dời cuộc họp sang thứ năm.","抱歉，我需要把会议改到周四。","工作沟通","B1"],
  ["vs068","Báo cáo này cần hoàn thành trước cuối tuần.","这份报告要在周末前完成。","工作沟通","B1"],
  ["vs069","Tôi rất vui vì được gặp lại bạn.","我很高兴又见到你。","情绪表达","A2"],
  ["vs070","Tôi hơi lo về kết quả kỳ thi.","我有点担心考试结果。","情绪表达","A2"],
  ["vs071","Đừng lo, mọi chuyện sẽ ổn thôi.","别担心，一切都会好的。","情绪表达","B1"],
  ["vs072","Làm ơn giúp tôi, tôi bị mất ví rồi.","请帮我，我钱包丢了。","紧急求助","A2"],
  ["vs073","Tôi cần gọi cảnh sát, ở đây vừa bị trộm.","我需要报警，这里刚被偷了。","紧急求助","B1"],
  ["vs074","Xin lỗi vì đã để bạn chờ lâu.","抱歉让你久等了。","道歉","A2"],
  ["vs075","Cuối tuần này bạn có rảnh đi ăn tối không?","这个周末你有空去吃晚饭吗？","邀请","A2"],
  ["vs076","Tôi rất muốn mời bạn đến nhà chơi.","我很想邀请你来家里玩。","邀请","B1"],
  ["vs077","Tôi có thể trả bằng thẻ không?","我可以用卡付吗？","付款","A2"],
  ["vs078","Cho tôi xin hoá đơn.","请给我发票。","付款","A1"],
  ["vs079","Chuyển khoản hay tiền mặt đều được.","转账或现金都可以。","付款","B1"],
  ["vs080","Tôi đồng ý với ý kiến của bạn.","我同意你的意见。","表达观点","A2"],
  ["vs081","Tôi hiểu ý bạn, nhưng tôi nghĩ khác.","我明白你的意思，但我的看法不同。","表达观点","B1"],
  ["vs082","Nói chung tôi tán thành, chỉ có điều thời gian hơi gấp.","总的来说我赞成，只是时间有点紧。","表达观点","B2"],
  ["vs083","Hành lý của tôi bị thất lạc.","我的行李丢了。","机场","A2"],
  ["vs084","Tôi được mang bao nhiêu ki-lô-gam hành lý?","我可以带多少公斤行李？","机场","B1"],
  ["vs085","Món này bị nguội rồi, làm ơn đổi giúp tôi.","这道菜凉了，请帮我换一份。","点餐","A2"],
  ["vs086","Bạn chụp giúp tôi một tấm ảnh nhé.","帮我拍张照吧。","旅行","A1"],
  ["vs087","Chỗ này nổi tiếng vì cảnh hoàng hôn rất đẹp.","这里因为日落很美而闻名。","旅行","B1"],
  ["vs088","Tết Nguyên Đán là dịp sum họp gia đình.","春节是家庭团聚的日子。","节日","A2"],
  ["vs089","Vào ngày lễ, đường phố rất đông người.","节日时街上人非常多。","节日","B1"],
  ["vs090","Tôi thích màu xanh hơn.","我更喜欢蓝色（绿色）。","比较","A1"],
  ["vs091","Cái này đắt hơn nhưng chất lượng tốt hơn.","这个贵一些，但质量更好。","比较","B1"],
  ["vs092","Năm sau tôi định đi Đà Nẵng du lịch.","明年我打算去岘港旅游。","计划","B1"],
  ["vs093","Nếu có thời gian, tôi sẽ học thêm tiếng Anh.","如果有时间，我会再学英语。","计划","B1"],
  ["vs094","Hồi nhỏ tôi sống ở nông thôn.","小时候我住在农村。","回忆","B1"],
  ["vs095","Trước đây tôi chưa từng nói tiếng Việt với người bản xứ.","以前我从没跟本地人说过越南语。","回忆","B2"],
  ["vs096","Nếu bạn luyện mỗi ngày, phát âm sẽ tốt lên nhanh.","如果你每天练，发音会很快变好。","建议","B2"],
  ["vs097","Bạn nên thử cách này, có lẽ hiệu quả hơn.","你该试试这个方法，可能更有效。","建议","B2"],
  ["vs098","Cô ấy nói rằng ngày mai cô ấy sẽ đến sớm.","她说她明天会早到。","转述","B2"],
  ["vs099","Anh ấy hỏi tôi có muốn đi cùng không.","他问我愿不愿意一起去。","转述","B2"],
  ["vs100","Cảm ơn lời mời của bạn, nhưng hôm đó tôi bận mất rồi.","谢谢你的邀请，但那天我实在有事。","委婉拒绝","B2"]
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
const sentences = hydrate()

const dialogues = [
  {
    "id": "vd001",
    "scene": "咖啡店点单",
    "level": "A1",
    "lines": [
      {
        "id": "vd001_1",
        "role": "Nhân viên",
        "text": "Chào bạn, bạn dùng gì ạ?",
        "cn": "你好，您要什么？"
      },
      {
        "id": "vd001_2",
        "role": "Khách",
        "text": "Cho tôi một cà phê sữa.",
        "cn": "给我一杯奶咖啡。"
      },
      {
        "id": "vd001_3",
        "role": "Nhân viên",
        "text": "Bạn uống nóng hay đá?",
        "cn": "您要热的还是冰的？"
      },
      {
        "id": "vd001_4",
        "role": "Khách",
        "text": "Cho tôi cà phê đá. Bao nhiêu tiền?",
        "cn": "我要冰咖啡。多少钱？"
      },
      {
        "id": "vd001_5",
        "role": "Nhân viên",
        "text": "Ba mươi nghìn đồng.",
        "cn": "三万盾。"
      }
    ]
  },
  {
    "id": "vd002",
    "scene": "问路",
    "level": "A1",
    "lines": [
      {
        "id": "vd002_1",
        "role": "Khách",
        "text": "Xin lỗi, nhà ga ở đâu?",
        "cn": "不好意思，车站在哪里？"
      },
      {
        "id": "vd002_2",
        "role": "Người qua đường",
        "text": "Bạn đi thẳng, rồi rẽ phải.",
        "cn": "你直走，然后右转。"
      },
      {
        "id": "vd002_3",
        "role": "Khách",
        "text": "Có xa không?",
        "cn": "远吗？"
      },
      {
        "id": "vd002_4",
        "role": "Người qua đường",
        "text": "Không xa, khoảng năm phút.",
        "cn": "不远，大概五分钟。"
      },
      {
        "id": "vd002_5",
        "role": "Khách",
        "text": "Cảm ơn bạn nhiều.",
        "cn": "非常感谢你。"
      }
    ]
  },
  {
    "id": "vd003",
    "scene": "初次见面",
    "level": "A1",
    "lines": [
      {
        "id": "vd003_1",
        "role": "Nam",
        "text": "Chào bạn, mình tên Nam. Còn bạn?",
        "cn": "你好，我叫南。你呢？"
      },
      {
        "id": "vd003_2",
        "role": "Lý Minh",
        "text": "Mình là Lý Minh, người Trung Quốc.",
        "cn": "我是李明，中国人。"
      },
      {
        "id": "vd003_3",
        "role": "Nam",
        "text": "Rất vui được gặp bạn. Bạn học gì ở đây?",
        "cn": "很高兴认识你。你在这里学什么？"
      },
      {
        "id": "vd003_4",
        "role": "Lý Minh",
        "text": "Mình học tiếng Việt.",
        "cn": "我学越南语。"
      },
      {
        "id": "vd003_5",
        "role": "Nam",
        "text": "Tiếng Việt khó không?",
        "cn": "越南语难吗？"
      },
      {
        "id": "vd003_6",
        "role": "Lý Minh",
        "text": "Hơi khó, nhưng mình rất thích.",
        "cn": "有点难，但我很喜欢。"
      }
    ]
  },
  {
    "id": "vd004",
    "scene": "看病",
    "level": "A2",
    "lines": [
      {
        "id": "vd004_1",
        "role": "Bác sĩ",
        "text": "Bạn bị sao?",
        "cn": "你怎么了？"
      },
      {
        "id": "vd004_2",
        "role": "Bệnh nhân",
        "text": "Tôi bị sốt và đau đầu.",
        "cn": "我发烧而且头疼。"
      },
      {
        "id": "vd004_3",
        "role": "Bác sĩ",
        "text": "Bạn bị sốt từ hôm qua à?",
        "cn": "你从昨天开始发烧吗？"
      },
      {
        "id": "vd004_4",
        "role": "Bệnh nhân",
        "text": "Vâng, từ tối hôm qua.",
        "cn": "是的，从昨晚开始。"
      },
      {
        "id": "vd004_5",
        "role": "Bác sĩ",
        "text": "Bạn uống thuốc này, nghỉ ngơi hai ngày.",
        "cn": "你吃这个药，休息两天。"
      }
    ]
  },
  {
    "id": "vd005",
    "scene": "打车",
    "level": "A2",
    "lines": [
      {
        "id": "vd005_1",
        "role": "Khách",
        "text": "Chào anh, anh đưa tôi đến chợ Bến Thành nhé.",
        "cn": "你好，请把我送到濱城市场。"
      },
      {
        "id": "vd005_2",
        "role": "Tài xế",
        "text": "Vâng, khoảng hai mươi phút là đến.",
        "cn": "好的，大概二十分钟到。"
      },
      {
        "id": "vd005_3",
        "role": "Khách",
        "text": "Đi đường này có bị kẹt xe không?",
        "cn": "走这条路会堵车吗？"
      },
      {
        "id": "vd005_4",
        "role": "Tài xế",
        "text": "Giờ này hơi đông, tôi đi đường khác cho nhanh.",
        "cn": "这个点有点堵，我走另一条路快一些。"
      },
      {
        "id": "vd005_5",
        "role": "Khách",
        "text": "Được, bao nhiêu tiền vậy anh?",
        "cn": "好的，多少钱呢？"
      },
      {
        "id": "vd005_6",
        "role": "Tài xế",
        "text": "Tám mươi nghìn, tôi tính theo đồng hồ.",
        "cn": "八万，我按计价器算。"
      }
    ]
  },
  {
    "id": "vd006",
    "scene": "银行换钱",
    "level": "A2",
    "lines": [
      {
        "id": "vd006_1",
        "role": "Nhân viên",
        "text": "Chào anh, anh cần giúp gì ạ?",
        "cn": "你好，需要什么帮助？"
      },
      {
        "id": "vd006_2",
        "role": "Khách",
        "text": "Tôi muốn đổi tiền nhân dân tệ sang đồng Việt Nam.",
        "cn": "我想把人民币换成越南盾。"
      },
      {
        "id": "vd006_3",
        "role": "Nhân viên",
        "text": "Anh đổi bao nhiêu ạ? Hôm nay tỉ giá là một ăn ba nghìn năm.",
        "cn": "您换多少？今天汇率是一比三千五。"
      },
      {
        "id": "vd006_4",
        "role": "Khách",
        "text": "Tôi đổi một nghìn tệ. Có mất phí không?",
        "cn": "我换一千。要手续费吗？"
      },
      {
        "id": "vd006_5",
        "role": "Nhân viên",
        "text": "Không mất phí, anh cho tôi xem hộ chiếu nhé.",
        "cn": "不收手续费，请给我看一下护照。"
      }
    ]
  },
  {
    "id": "vd007",
    "scene": "看房租房",
    "level": "B1",
    "lines": [
      {
        "id": "vd007_1",
        "role": "Người thuê",
        "text": "Chị ơi, phòng này còn trống không ạ?",
        "cn": "你好，这间房还空着吗？"
      },
      {
        "id": "vd007_2",
        "role": "Chủ nhà",
        "text": "Còn, phòng mới sửa lại, có ban công.",
        "cn": "还空着，房间刚翻修过，有阳台。"
      },
      {
        "id": "vd007_3",
        "role": "Người thuê",
        "text": "Giá thuê bao nhiêu một tháng? Có gồm tiền điện nước không?",
        "cn": "一个月租金多少？包含水电费吗？"
      },
      {
        "id": "vd007_4",
        "role": "Chủ nhà",
        "text": "Sáu triệu một tháng, điện nước tính riêng theo hoá đơn.",
        "cn": "一个月六百万，水电按账单另算。"
      },
      {
        "id": "vd007_5",
        "role": "Người thuê",
        "text": "Tôi cần đặt cọc trước bao lâu?",
        "cn": "我需要提前多久交押金？"
      },
      {
        "id": "vd007_6",
        "role": "Chủ nhà",
        "text": "Đặt cọc một tháng, hợp đồng tối thiểu sáu tháng.",
        "cn": "押一个月，合同最少六个月。"
      }
    ]
  },
  {
    "id": "vd008",
    "scene": "办手机卡",
    "level": "A1",
    "lines": [
      {
        "id": "vd008_1",
        "role": "Nhân viên",
        "text": "Chào bạn, bạn cần gì ạ?",
        "cn": "你好，你需要什么？"
      },
      {
        "id": "vd008_2",
        "role": "Khách",
        "text": "Tôi muốn mua một sim điện thoại có 4G.",
        "cn": "我想买一张有 4G 的手机卡。"
      },
      {
        "id": "vd008_3",
        "role": "Nhân viên",
        "text": "Sim này một tháng có ba mươi gigabyte, giá một trăm nghìn.",
        "cn": "这张卡一个月 30GB，价格十万。"
      },
      {
        "id": "vd008_4",
        "role": "Khách",
        "text": "Tôi dùng một tháng thôi, có gói ngắn hơn không?",
        "cn": "我只用一个月，有更短的套餐吗？"
      },
      {
        "id": "vd008_5",
        "role": "Nhân viên",
        "text": "Có gói mười lăm ngày, sáu mươi nghìn.",
        "cn": "有十五天的套餐，六万。"
      },
      {
        "id": "vd008_6",
        "role": "Khách",
        "text": "Vậy lấy gói đó, cảm ơn bạn.",
        "cn": "那就要那个，谢谢。"
      }
    ]
  }
]

module.exports = { sentences, dialogues }
