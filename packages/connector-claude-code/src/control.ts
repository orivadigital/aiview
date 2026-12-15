import {
  type ConnectorContext,
  type ControlOptions,
  HookControl,
  preToolUseDialect,
} from '@aiview/engine';
import { toolKind } from './tools';

export { CONTROL, type ControlOptions, type HookCall, type HookFeed } from '@aiview/engine';

/** Control over Claude Code through its hooks. */
export class ClaudeCodeControl extends HookControl {
  constructor(context: ConnectorContext, options: ControlOptions = {}) {
    super(context, preToolUseDialect(toolKind), options);
  }
}
