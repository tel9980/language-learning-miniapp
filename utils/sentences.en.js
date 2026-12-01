// 英语口语素材：句子跟读 + 情景对话（自动拆分自 sentences.js，改内容直接改这里）
// 每条句子：{ id, text, cn, scene, level }；每组对话：{ id, scene, level, lines: [{ id, role, text, cn }] }

// 句子用列式编码（第二十四轮 S24-11），对话条数少、结构嵌套，仍按对象写。
// 对外仍是 { sentences: [...], dialogues: [...] }。
const K = ["id","text","cn","scene","level"]
const R = [
  ["s001","Could you help me with this, please?","你能帮我一下吗？","日常求助","A2"],
  ["s002","I would like a cup of coffee, please.","我想要一杯咖啡。","点餐","A1"],
  ["s003","Excuse me, how can I get to the nearest station?","打扰一下，最近的车站怎么走？","问路","A2"],
  ["s004","Nice to meet you. My name is Li Ming.","很高兴认识你，我叫李明。","自我介绍","A1"],
  ["s005","I am really looking forward to the weekend.","我非常期待周末。","日常闲聊","B1"],
  ["s006","Sorry, I did not catch that. Could you say it again?","抱歉，我没听清，能再说一遍吗？","沟通澄清","A2"],
  ["s007","It is a great idea, but I have a small concern.","这是个好主意，但我有点小顾虑。","表达观点","B1"],
  ["s008","Thank you so much for your help today.","非常感谢你今天的帮助。","表达感谢","A2"],
  ["s009","I usually go jogging in the early morning.","我通常一大早去慢跑。","生活习惯","A2"],
  ["s010","Let us discuss the details after lunch.","我们午饭后讨论细节吧。","工作沟通","B1"],
  ["s011","The weather is lovely today, is not it?","今天天气真好，不是吗？","日常闲聊","A2"],
  ["s012","I am afraid I cannot make it on time.","恐怕我没法准时到了。","沟通澄清","B1"],
  ["s013","Could I have the bill, please?","可以给我账单吗？","点餐","A1"],
  ["s014","This is the best movie I have seen this year.","这是我今年看过最好的电影。","日常闲聊","B1"],
  ["s015","Can you recommend a good place to visit here?","你能推荐这里一个好玩的地方吗？","日常求助","B1"],
  ["s016","I completely understand how you feel.","我完全理解你的感受。","表达观点","B1"],
  ["s017","Please let me know if you need anything else.","如果还需要别的请告诉我。","工作沟通","B1"],
  ["s018","I would rather stay in and read a book.","我更想待在家里看书。","生活习惯","B1"],
  ["s019","Hold on a second, I will be right back.","稍等一下，我马上回来。","日常求助","A2"],
  ["s020","That sounds wonderful. Count me in!","听起来太棒了，算我一个！","日常闲聊","A2"],
  ["s021","My name is Wang Lin. Nice to meet you.","我叫王林，很高兴认识你。","自我介绍","A1"],
  ["s022","I would like to book a table for two.","我想订一张两人桌。","点餐","A2"],
  ["s023","Where is the nearest subway station?","最近的地铁站在哪里？","问路","A1"],
  ["s024","Turn left at the traffic lights.","在红绿灯处左转。","问路","A1"],
  ["s025","I get up at seven every morning.","我每天早上七点起床。","生活习惯","A1"],
  ["s026","Could you speak a little more slowly?","你能说慢一点吗？","沟通澄清","A2"],
  ["s027","I think this plan needs more time.","我觉得这个计划需要更多时间。","表达观点","B1"],
  ["s028","I really appreciate your help with this.","非常感谢你在这件事上的帮助。","表达感谢","B2"],
  ["s029","Let me get back to you on that tomorrow.","这件事我明天再答复你。","工作沟通","B2"],
  ["s030","I have been learning English for three years.","我学英语已经三年了。","自我介绍","B1"],
  ["s031","Would you mind opening the window?","你介意开一下窗吗？","日常求助","B1"],
  ["s032","The train leaves at half past eight.","火车八点半出发。","出行","A1"],
  ["s033","I am sorry, but I have to cancel our meeting.","很抱歉，我得取消我们的会议。","工作沟通","B2"],
  ["s034","This soup tastes a bit too salty to me.","我觉得这汤有点太咸了。","点餐","A2"],
  ["s035","I often listen to music while working.","我经常边工作边听音乐。","生活习惯","B1"],
  ["s036","Could you tell me where the restroom is?","你能告诉我洗手间在哪里吗？","问路","A2"],
  ["s037","That is exactly what I was thinking.","这正是我在想的。","表达观点","B2"],
  ["s038","Please feel free to ask me any questions.","有任何问题尽管问我。","工作沟通","B1"],
  ["s039","I am going to visit my grandparents this weekend.","这周末我打算去看望祖父母。","日常闲聊","A2"],
  ["s040","Thanks for letting me know. I will be there.","谢谢你告诉我，我会去的。","表达感谢","B1"],
  ["s041","Could you give me a hand with these bags?","能帮我拿一下这些包吗？","日常求助","A2"],
  ["s042","I am not feeling well today.","我今天不太舒服。","看医生","A1"],
  ["s043","You should see a doctor about that cough.","你那个咳嗽应该去看看医生。","看医生","B1"],
  ["s044","Take this medicine twice a day after meals.","这药一天两次，饭后吃。","看医生","B1"],
  ["s045","My phone battery is about to die.","我手机电池快没电了。","日常求助","A2"],
  ["s046","Can I borrow your charger for a moment?","能借你的充电器用一下吗？","日常求助","A2"],
  ["s047","I would like to check in, please.","我想办理入住。","旅行","A2"],
  ["s048","Here is my passport and booking confirmation.","这是我的护照和预订确认单。","旅行","B1"],
  ["s049","What time is check-out tomorrow?","明天几点退房？","旅行","A2"],
  ["s050","I would like to fly to Shanghai on Monday.","我想周一飞上海。","旅行","A2"],
  ["s051","Is this seat taken?","这个座位有人吗？","出行","A1"],
  ["s052","Could you keep an eye on my luggage?","能帮我看一下行李吗？","旅行","B1"],
  ["s053","I am here on business.","我是来出差的。","旅行","B1"],
  ["s054","The flight has been delayed by an hour.","航班延误了一小时。","旅行","B1"],
  ["s055","I would like a window seat, please.","我想要一个靠窗的座位。","旅行","A2"],
  ["s056","Let me introduce you to my colleague.","让我把你介绍给我的同事。","自我介绍","B1"],
  ["s057","I have heard a lot about you.","我听说过你很多事。","自我介绍","B1"],
  ["s058","We have met before, at the conference.","我们以前见过，在会议上。","自我介绍","B2"],
  ["s059","Please call me by my first name.","请直呼我的名字就好。","自我介绍","B1"],
  ["s060","It is a pleasure to work with you.","和你共事很愉快。","工作沟通","B2"],
  ["s061","Could we schedule a call for tomorrow?","我们能把电话会议定在明天吗？","工作沟通","B1"],
  ["s062","I will send you the files by email.","我会把文件通过邮件发给你。","工作沟通","A2"],
  ["s063","Can you walk me through the process?","你能带我过一遍流程吗？","工作沟通","B2"],
  ["s064","Let us take a short break.","我们休息一下吧。","工作沟通","A2"],
  ["s065","I would like to extend the deadline by a week.","我想把截止日期延长一周。","工作沟通","B2"],
  ["s066","That is not quite what I had in mind.","这和我想的不太一样。","表达观点","B2"],
  ["s067","I see your point, but I disagree.","我明白你的意思，但我不同意。","表达观点","B2"],
  ["s068","From my point of view, it is worth a try.","在我看来，值得一试。","表达观点","B2"],
  ["s069","I am not sure I follow you.","我不太确定我听懂了。","沟通澄清","B1"],
  ["s070","Could you explain that in a different way?","你能换种方式解释一下吗？","沟通澄清","B1"],
  ["s071","Let me make sure I understand correctly.","让我确认一下我理解得对不对。","沟通澄清","B2"],
  ["s072","Just to clarify, we meet at six, right?","确认一下，我们六点见面，对吧？","沟通澄清","B1"],
  ["s073","I owe you one. Thank you!","我欠你一个人情，谢谢！","表达感谢","B1"],
  ["s074","You are very welcome. It was my pleasure.","不客气，这是我的荣幸。","表达感谢","B1"],
  ["s075","I really appreciate you taking the time.","非常感谢你抽时间。","表达感谢","B2"],
  ["s076","Thanks a lot, that helped a great deal.","太感谢了，帮了大忙。","表达感谢","B1"],
  ["s077","I am sorry for the inconvenience.","很抱歉带来不便。","道歉","B1"],
  ["s078","It was my mistake, I apologize.","是我的错，我道歉。","道歉","B1"],
  ["s079","Please forgive me for being late.","请原谅我迟到了。","道歉","B2"],
  ["s080","No worries, these things happen.","没关系，这种事难免。","道歉","B1"],
  ["s081","I accept your apology. Let us move on.","我接受你的道歉，我们继续吧。","道歉","B2"],
  ["s082","How was your weekend?","你周末过得怎么样？","日常闲聊","A2"],
  ["s083","I am planning to learn a new language.","我打算学一门新语言。","日常闲聊","B1"],
  ["s084","Long time no see! How have you been?","好久不见！你还好吗？","日常闲聊","B1"],
  ["s085","I am looking forward to our trip.","我很期待我们的旅行。","日常闲聊","B1"],
  ["s086","That is really kind of you.","你真是太好了。","日常闲聊","B1"],
  ["s087","I could not agree with you more.","我完全同意你。","表达观点","B2"],
  ["s088","Let us agree to disagree on this one.","这件事我们就各持己见吧。","表达观点","B2"],
  ["s089","I try to exercise at least three times a week.","我尽量每周至少锻炼三次。","生活习惯","B1"],
  ["s090","I usually have breakfast before work.","我通常上班前吃早餐。","生活习惯","A1"],
  ["s091","I go to bed around eleven at night.","我晚上十一点左右睡觉。","生活习惯","A1"],
  ["s092","I am trying to cut down on sugar.","我在尽量减少吃糖。","生活习惯","B1"],
  ["s093","Reading helps me relax before sleep.","阅读能帮我在睡前放松。","生活习惯","B1"],
  ["s094","Can you recommend a good restaurant nearby?","你能推荐附近一家好餐厅吗？","点餐","B1"],
  ["s095","I am allergic to peanuts.","我对花生过敏。","点餐","B1"],
  ["s096","Could we get the check, please?","能给我们结账吗？","点餐","A2"],
  ["s097","This dish is not what I ordered.","这道菜不是我点的。","点餐","B1"],
  ["s098","I would like the same as him, please.","我要和他一样的，谢谢。","点餐","A2"],
  ["s099","Do you have any vegetarian options?","你们有素食选项吗？","点餐","B1"],
  ["s100","It is a bit cold in here, is not it?","这里有点冷，不是吗？","日常闲聊","A2"],
  ["s101","Could you turn down the music a little?","你能把音乐调小声点吗？","日常求助","B1"],
  ["s102","I need to use the restroom urgently.","我急需用洗手间。","日常求助","A2"],
  ["s103","Would you like some help with that?","你需要帮忙吗？","日常求助","A2"],
  ["s104","I am looking for the nearest ATM.","我在找最近的取款机。","问路","A2"],
  ["s105","It is about a ten-minute walk from here.","从这里走大约十分钟。","问路","A2"],
  ["s106","Sorry, I am a stranger here myself.","抱歉，我对这里也不熟。","问路","B1"],
  ["s107","Go straight and turn right at the corner.","直走，在拐角处右转。","问路","A1"],
  ["s108","I have been looking forward to this for weeks.","我好几周都在盼着这个。","日常闲聊","B2"],
  ["s109","That is a great question.","这是个好问题。","表达观点","B1"],
  ["s110","Let me think about it for a second.","让我想一下。","沟通澄清","A2"],
  ["s111","I will get back to you as soon as possible.","我会尽快回复你。","工作沟通","B1"],
  ["s112","Please do not hesitate to contact me.","请随时联系我。","工作沟通","B2"],
  ["s113","Could you send me the invoice for last month?","能把上个月的发票发给我吗？","财务","A2"],
  ["s114","The budget for this quarter has already been approved.","这个季度的预算已经批准了。","财务","B1"],
  ["s115","Our revenue grew by twelve percent year on year.","我们的收入同比增长了一成二。","财务","B1"],
  ["s116","Please keep the receipt in case we need to claim it back.","请保留收据，以防我们需要报销。","财务","B1"],
  ["s117","The audit report will be ready by the end of the week.","审计报告这周内能出。","财务","B2"],
  ["s118","We need to improve cash flow before the end of the quarter.","我们得在季度末前改善现金流。","财务","B2"],
  ["s119","Is this expense covered by the company?","这项费用公司报销吗？","财务","A2"],
  ["s120","They are looking for investors to raise more capital.","他们在找投资人募集更多资金。","财务","B2"]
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
    "id": "d001",
    "scene": "咖啡店点餐",
    "level": "A2",
    "lines": [
      {
        "id": "d001_1",
        "role": "店员",
        "text": "Good morning! What can I get for you?",
        "cn": "早上好！您需要点什么？"
      },
      {
        "id": "d001_2",
        "role": "顾客",
        "text": "I would like a medium latte, please.",
        "cn": "我想要一杯中杯拿铁。"
      },
      {
        "id": "d001_3",
        "role": "店员",
        "text": "Would you like anything else?",
        "cn": "还需要别的吗？"
      },
      {
        "id": "d001_4",
        "role": "顾客",
        "text": "No, thank you. That is all.",
        "cn": "不用了，谢谢，就这些。"
      }
    ]
  },
  {
    "id": "d002",
    "scene": "问路",
    "level": "A2",
    "lines": [
      {
        "id": "d002_1",
        "role": "游客",
        "text": "Excuse me, is this the way to the city museum?",
        "cn": "打扰一下，这是去市博物馆的路吗？"
      },
      {
        "id": "d002_2",
        "role": "路人",
        "text": "Yes, just go straight for two blocks.",
        "cn": "是的，直走两个街区就到。"
      },
      {
        "id": "d002_3",
        "role": "游客",
        "text": "Thank you very much!",
        "cn": "非常感谢！"
      }
    ]
  },
  {
    "id": "d003",
    "scene": "初次见面",
    "level": "A2",
    "lines": [
      {
        "id": "d003_1",
        "role": "A",
        "text": "Hi, I do not think we have met. I am Wang Lin.",
        "cn": "你好，我们好像没见过，我叫王林。"
      },
      {
        "id": "d003_2",
        "role": "B",
        "text": "Nice to meet you, I am Emma.",
        "cn": "很高兴认识你，我是艾玛。"
      },
      {
        "id": "d003_3",
        "role": "A",
        "text": "Nice to meet you too. Where are you from?",
        "cn": "我也很高兴认识你，你来自哪里？"
      }
    ]
  },
  {
    "id": "d004",
    "scene": "约会时间",
    "level": "B1",
    "lines": [
      {
        "id": "d004_1",
        "role": "A",
        "text": "Are we still on for dinner tomorrow?",
        "cn": "我们明天晚饭还照常吗？"
      },
      {
        "id": "d004_2",
        "role": "B",
        "text": "Yes, but can we make it seven instead?",
        "cn": "照常，不过能改到七点吗？"
      },
      {
        "id": "d004_3",
        "role": "A",
        "text": "Sure, seven works for me.",
        "cn": "当然，七点我可以。"
      }
    ]
  },
  {
    "id": "d005",
    "scene": "购物退货",
    "level": "B1",
    "lines": [
      {
        "id": "d005_1",
        "role": "顾客",
        "text": "Hello, I would like to return this item.",
        "cn": "你好，我想退这件商品。"
      },
      {
        "id": "d005_2",
        "role": "店员",
        "text": "Do you have the receipt with you?",
        "cn": "您带收据了吗？"
      },
      {
        "id": "d005_3",
        "role": "顾客",
        "text": "Yes, here it is.",
        "cn": "带了，给你。"
      }
    ]
  },
  {
    "id": "d006",
    "scene": "机场值机",
    "level": "B1",
    "lines": [
      {
        "id": "d006_1",
        "role": "旅客",
        "text": "Good afternoon. I would like to check in for flight CA123.",
        "cn": "下午好，我想办理 CA123 航班的值机。"
      },
      {
        "id": "d006_2",
        "role": "地勤",
        "text": "May I see your passport, please?",
        "cn": "可以看一下您的护照吗？"
      },
      {
        "id": "d006_3",
        "role": "旅客",
        "text": "Here you are. I have one bag to check.",
        "cn": "给你。我有一件行李要托运。"
      },
      {
        "id": "d006_4",
        "role": "地勤",
        "text": "Thank you. Your seat is 24A, boarding at 9:40.",
        "cn": "谢谢。您的座位是 24A，9:40 登机。"
      }
    ]
  },
  {
    "id": "d007",
    "scene": "看医生",
    "level": "B2",
    "lines": [
      {
        "id": "d007_1",
        "role": "医生",
        "text": "What seems to be the problem today?",
        "cn": "今天哪里不舒服？"
      },
      {
        "id": "d007_2",
        "role": "患者",
        "text": "I have had a headache since yesterday evening.",
        "cn": "我从昨天晚上开始头疼。"
      },
      {
        "id": "d007_3",
        "role": "医生",
        "text": "Do you have any other symptoms, like a fever?",
        "cn": "还有其他症状吗，比如发烧？"
      },
      {
        "id": "d007_4",
        "role": "患者",
        "text": "No, just the headache. It is getting worse.",
        "cn": "没有，只是头疼，而且越来越严重。"
      }
    ]
  },
  {
    "id": "d008",
    "scene": "电话预约",
    "level": "B2",
    "lines": [
      {
        "id": "d008_1",
        "role": "接待员",
        "text": "Good morning, how may I help you?",
        "cn": "早上好，有什么可以帮您？"
      },
      {
        "id": "d008_2",
        "role": "来电者",
        "text": "I would like to make an appointment with Dr. Smith.",
        "cn": "我想约史密斯医生。"
      },
      {
        "id": "d008_3",
        "role": "接待员",
        "text": "Would Thursday afternoon at three work for you?",
        "cn": "周四下午三点您方便吗？"
      },
      {
        "id": "d008_4",
        "role": "来电者",
        "text": "That would be perfect. Thank you.",
        "cn": "那太好了，谢谢。"
      }
    ]
  }
]

module.exports = { sentences, dialogues }
