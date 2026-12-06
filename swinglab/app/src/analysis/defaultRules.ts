/**
 * 研究部の rules.json を読み込んで形を確かめたもの。
 * rules.json は研究部の担当ファイル（開発部は読むだけ）。
 */
import rulesJson from './rules.json';
import { parseRules } from './rules';
import type { RulesFile } from './types';

export const defaultRules: RulesFile = parseRules(rulesJson);
