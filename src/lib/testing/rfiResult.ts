// Test fixture: an RFI Generation result in the layout its skill prescribes, built from the skill's own worked blocks
// (data/tryitout-prompts/rfi-generation-from-findings/SKILL.md), so it follows any change of that layout.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const skill = readFileSync(join(process.cwd(), 'data/tryitout-prompts/rfi-generation-from-findings/SKILL.md'), 'utf8')
const worked = /Blocks:\s*```\n([\s\S]*?)```/.exec(skill)![1]
export const RFI_RESULT: string = [
  '## Index',
  'draft_id | source_finding | priority | assigned_to',
  'RFI-DRAFT-01 | X-1 | HIGH | Ilmanvaihto',
  'RFI-DRAFT-02 | X-2 | MEDIUM | TO BE DECIDED BY COORDINATOR',
  'RFI-DRAFT-03 | X-3 | LOW | Arkkitehti',
  '',
  '## Draft RFIs',
  '',
  worked.trim(),
  '',
  'Checklist: X-1, X-2, X-3',
  '',
  'Draft for engineer review. RFIs are written only from the findings table; nothing was checked in the model.',
].join('\n')
