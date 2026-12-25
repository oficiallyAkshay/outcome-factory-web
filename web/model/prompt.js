// The intake is not ready for new users yet: until it is, New outcome hands them a prompt for their own Claude, which
// asks the questions and files the goal, straight into Outcome Factory or into Linear. views/new.js draws that screen.
const FILE = {
  direct: `To file it on this Mac:
- Read "url" and "token" from ~/.outcome-factory/engine.json.
- POST <url>/api/goals with the header "Authorization: Bearer <token>" and the JSON body {"text": "<the whole draft>", "repo": "<repository name>"}. With one repository, leave "repo" out. If the name is wrong or missing, the reply lists the known names.
- Use this API only. Do not edit the database.`,
  linear: `To file it in Linear:
- Use your Linear connection. Create one issue in the team my Outcome Factory is connected to. Ask me which team if you are not sure.
- Title it "Parent: <title>". The description is the rest of the draft, with the "## Done when" heading and its list.
- Leave it in Todo, not Backlog. If Outcome Factory works on several repositories, add the label repo:<name>.`,
};

export const soonPrompt = (to = 'direct', goal = '') => `Help me file a new outcome ${to === 'linear' ? 'for Outcome Factory into Linear' : 'into Outcome Factory'}: a goal it works on until it is done.
${goal ? `\nMy goal: ${goal}\n` : ''}
1. ${goal ? 'Start from my goal above.' : 'Ask me for my goal.'} Then ask me questions, one at a time, until you are clear on it.
2. Write it in this shape. The first line is the title.

<one sentence: what should be true>

## Done when
- [ ] <something a person or a check can see>

## Constraints
- <what must stay true or must not happen>

3. Show me the draft. File it only after I say yes.

${FILE[to]}`;
