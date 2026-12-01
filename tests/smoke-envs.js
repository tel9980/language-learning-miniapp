// 多环境冒烟（第三十五轮）：在**独立进程**里把 17 个页面按 7 种环境各跑一遍。
//
// 为什么必须独立进程：换环境要清 utils/* 的模块缓存（storage/profile/badges 都把状态
// 缓存在模块级变量里），在主测试进程里清缓存会把后面所有用例的模块实例一起换掉。
//
// 为什么需要它：第三十四轮那个白屏 —— 错词本读 storage.INTERVALS，而冒烟只用
// 「adult / en / 有数据」一种环境跑过；空数据下那个分支根本不求值，17 页全绿，线上白屏。
//
// 单独运行：node tests/smoke-envs.js
const sp = require('./smoke-pages')
const problems = []
try {
  sp.sweepScenarios(problems, null)
} catch (e) {
  problems.push('多环境冒烟自身出错: ' + (e && e.message))
}
process.stdout.write('\n__PROBLEMS__' + JSON.stringify(problems) + '\n')
