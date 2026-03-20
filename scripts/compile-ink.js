/**
 * scripts/compile-ink.js
 * 将 stories/*.ink 编译为 stories/*.ink.json
 * 运行：node scripts/compile-ink.js
 */

import { readFileSync, writeFileSync, readdirSync } from 'fs'
import { join, basename } from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const STORIES_DIR = join(__dirname, '..', 'stories')

async function main() {
  // 动态导入 inkjs compiler
  let Compiler
  try {
    const mod = await import('inkjs/full')
    Compiler = mod.Compiler
  } catch {
    console.error('❌ 无法导入 inkjs/full，请确保已安装 inkjs@2')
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
