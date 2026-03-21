/**
 * scripts/compile-ink.js
 * 将 stories/*.ink 编译为 stories/*.ink.json
 * 运行：node scripts/compile-ink.js
 */

import { readFileSync, writeFileSync, readdirSync } from 'fs'
import { join, basename } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { createRequire } from 'module'

const __dirname = dirname(fileURLToPath(import.meta.url))
const STORIES_DIR = join(__dirname, '..', 'stories')

// 用 Node 原生 require 加载，避免 ESM 转换破坏 inkjs 原型链
const _require = createRequire(import.meta.url)

async function main() {
  // 用 createRequire 加载 inkjs/full（避免 ESM dynamic import 破坏原型链）
  let Compiler
  try {
    const inkFull = _require('inkjs/full')
    Compiler = inkFull.Compiler || inkFull.default?.Compiler
    if (typeof Compiler !== 'function') throw new Error('Compiler 不是函数')
  } catch (e) {
    console.error('❌ 无法加载 inkjs/full:', e.message)
    process.exit(1)
  }

  const inkFiles = readdirSync(STORIES_DIR).filter(f => f.endsWith('.ink'))

  if (inkFiles.length === 0) {
    console.log('没有找到 .ink 文件')
    return
  }

  for (const file of inkFiles) {
    const inputPath  = join(STORIES_DIR, file)
    const outputPath = join(STORIES_DIR, file.replace('.ink', '.ink.json'))

    console.log(`编译 ${file} ...`)

    const source = readFileSync(inputPath, 'utf-8')

    try {
      const compiler = new Compiler(source)
      const story = compiler.Compile()
      const json = story.ToJson()

      writeFileSync(outputPath, json, 'utf-8')
      console.log(`  ✅ → ${basename(outputPath)}`)
    } catch (e) {
      console.error(`  ❌ 编译失败: ${e.message}`)
    }
  }

  console.log('\n编译完成！')
}

main()
