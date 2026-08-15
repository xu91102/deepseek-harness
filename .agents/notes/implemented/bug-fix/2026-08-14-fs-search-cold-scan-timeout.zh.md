# Agent Note: Grep 为冷扫描保留一分钟

Status: implemented

[English](2026-08-14-fs-search-cold-scan-timeout.md) | 中文

## Problem

文件系统 `Glob` 和 `Grep` 工具从[原始搜索工具决策](../../archived/feature/2026-07-09-bash-backed-grep-glob-discovery.md)继承了共享的 30 秒默认协作式超时。在 Windows 上冷执行 `Grep` 扫描一个已填充的 npm 缓存时，ripgrep 为压缩 bundle 中的匹配项生成 JSON 约需 39 秒。因此，超时策略会在一个有限搜索返回前将其中止，而父级并行工具调用会把这次取消报告为工具失败。

输出上限仍会限制保留的结果，但不会缩短 ripgrep 扫描目录树和序列化超长匹配行所需的时间。尤其是 ripgrep 的 `--max-columns` 行为无法可靠缩短 JSON 匹配记录，因此增加该参数不能消除已观测到的问题。

## Decision

`@deepseek-ai/dsh-tool-fs-search` 为 `Grep` 提供 60 秒的默认协作式超时，而 `Glob` 保留 30 秒默认值。本决策只取代原始决策中共享的 30 秒默认值；其余搜索约定继续有效。公开的 `timeoutMs` 配置仍是同时作用于两个工具的部署覆盖项，subprocess 的终止宽限期保持不变。

`Grep` 的一分钟默认值为实测冷扫描提供了适当余量，同时仍保持有限边界。同一目录树上的 `Glob` 实测约 1.6 秒，因此没有当前需求支持扩大其默认值。输出保留、原始输出溢出处理、取消传播以及内置 ripgrep 调用均不改变。

## Alternatives considered

- **保留 30 秒默认值并增加 `--max-columns`。** 不采用，因为 ripgrep 在 JSON 模式下仍可能输出完整匹配行，已观测到的扫描仍可能超时。
- **使用五分钟或无限默认值。** 不采用，因为这会延迟异常搜索的恢复，并使工具调用超时策略远超实测需求。
- **默认排除依赖或缓存目录。** 不采用，因为调用方可能有意搜索这些目录树；静默缩小搜索范围会改变工具语义，而不是修正不足的时间预算。

## Consequences

冷启动但有限的 `Grep` 搜索现在最多可运行一分钟，之后才会被协作式取消；`Glob` 保留原来的 30 秒恢复边界。需要更短或更长共享预算的部署仍可设置 `timeoutMs`；适用预算耗尽时，调用方仍会收到 `SEARCH_ABORTED`。注册测试固定两个默认值，既有超时覆盖与取消测试继续保证行为可配置、可中止。
