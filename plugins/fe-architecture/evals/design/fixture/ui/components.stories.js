import { Button, Status } from './index.js';

export default { title: 'Controls/Examples' };
export const SmallFrame = { render: () => Button({ label: 'Inspect', variant: 'frame', size: 'small' }) };
export const SmallPlain = { render: () => Button({ label: 'Inspect', variant: 'plain', size: 'small' }) };
export const StateChange = { render: () => Status({ label: 'Changed', tone: 'signal' }) };
export const QuietState = { render: () => Status({ label: 'Closed', tone: 'neutral' }) };
