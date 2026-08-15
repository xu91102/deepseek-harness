# Agent Note: Grep allows a full minute for cold scans

Status: implemented

English | [中文](2026-08-14-fs-search-cold-scan-timeout.zh.md)

## Problem

The filesystem `Glob` and `Grep` tools inherited a shared 30-second default cooperative timeout from the [original search-tool decision](../../archived/feature/2026-07-09-bash-backed-grep-glob-discovery.md). A cold Windows `Grep` search across a populated npm cache took about 39 seconds when ripgrep emitted JSON for matches in minified bundles. The timeout policy therefore aborted a finite search before it could return, and a parent parallel tool call reported the cancellation as a tool failure.

The output caps still bounded retained results, but they did not reduce the time ripgrep needed to scan the tree and serialize a long matching line. In particular, ripgrep's `--max-columns` behavior did not reliably shorten JSON match records, so adding that flag would not close the observed gap.

## Decision

`@deepseek-ai/dsh-tool-fs-search` gives `Grep` a 60-second default cooperative timeout while `Glob` retains its 30-second default. This supersedes only the original decision's shared 30-second default; its remaining search contracts stay in force. The public `timeoutMs` configuration remains a shared deployment override for both tools, and the subprocess termination grace remains unchanged.

The one-minute `Grep` default covers the measured cold scan with useful margin while retaining a finite bound. A same-tree `Glob` measurement completed in about 1.6 seconds, so its default does not expand without a current need. Output retention, raw-output overflow handling, cancellation propagation, and the packaged ripgrep invocation are unchanged.

## Alternatives considered

- **Keep the 30-second default and add `--max-columns`.** Rejected because ripgrep can still emit the complete matching line in JSON mode, so the observed scan remains vulnerable to timeout.
- **Use a five-minute or unbounded default.** Rejected because it would delay recovery from pathological searches and weaken the tool-call timeout policy far beyond the measured need.
- **Exclude dependency or cache directories by default.** Rejected because callers intentionally search those trees, and silently narrowing the search domain would change tool semantics rather than correct the insufficient budget.

## Consequences

Cold but finite `Grep` searches may run for up to one minute before cooperative cancellation; `Glob` retains its previous 30-second recovery bound. Deployments that need a shorter or longer shared budget can still set `timeoutMs`, and callers still receive `SEARCH_ABORTED` when the applicable budget expires. Registration tests pin both defaults, while the existing timeout-override and cancellation tests preserve the configurable and abortable behavior.
