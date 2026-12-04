// Dev-only harness: /graph-harness.html?n=12|80|0&theme=light|dark&only=<filter>&picture=0&w=<page width in px>
// Mounts the Graph page on made-up data, with no account and no server, so its look can be checked at any size.
// n=subjects is a learner with five subjects spread over five whiteboards (only=f:wm or f:wm,ro,pa shows some of them);
// unsorted=<count> leaves that many ideas without a subject, and sort=running|error shows the sorting under way or stopped.
import './proto.css';
import './plan.css';
import '../../ui/ui.css';
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {GraphPage} from './Graph';
import type {GraphData, Place} from './graphView';

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get('theme') ?? 'dark';
if (q.has('picture')) localStorage.setItem('pg.graph.picture', q.get('picture')!); else localStorage.removeItem('pg.graph.picture');

const places: Place[] = [
  {id: 'q4', title: 'Whiteboard', kind: 'whiteboard', test: {id: 'T1', title: 'ECON101 Knowledge Quiz 4: chapters 7, 8 and 9'}},
  {id: 'wm', title: 'Whiteboard', kind: 'whiteboard', test: {id: 'T2', title: 'World Models and Physical AI Reading'}},
  {id: 'p2', title: 'Project 2', kind: 'project'},
];
const ideas: [string, string, string][] = [
  ['Tariff as import tax', 'A tariff is a tax on imports that raises the price buyers pay at home and shelters domestic producers.', 'q4'],
  ['Free trade area removes internal tariffs', 'Members of a free trade area drop tariffs between themselves but each keeps its own toward outsiders.', 'q4'],
  ['Customs union adds common external tariff', 'A customs union is a free trade area whose members also agree one tariff toward everyone outside it.', 'q4'],
  ['Five levels of economic integration', 'Integration deepens from free trade area to customs union, common market, economic union and political union.', 'q4'],
  ['Krugman\'s warning on strategic trade policy', 'Strategic trade policy invites retaliation and capture by interest groups, so its gains are rarely realised.', 'q4'],
  ['EgoScale three-stage training', 'EgoScale pretrains on egocentric human video, aligns on a small paired set, then fine-tunes on robot data.', 'wm'],
  ['Recorder and cameras define the data', 'What a robot can learn is bounded by what the recording rig captures: viewpoints, frame rate and proprioception.', 'wm'],
  ['Classifying data by training signal', 'Datasets split by whether they carry actions, only observations, or language, which decides the loss that can be used.', 'wm'],
  ['Six Sigma counts defects per million', 'Six Sigma measures quality as defects per million opportunities rather than as a percentage passed.', 'p2'],
  ['Six Sigma target of 3.4 per million', 'A process at six sigma yields no more than 3.4 defects per million opportunities.', 'p2'],
  ['More sigmas means fewer defects', 'Each added sigma of margin between the process mean and the limit cuts the defect rate by orders of magnitude.', 'p2'],
  ['Six Sigma descends from TQM', 'Six Sigma grew out of total quality management, keeping its customer focus and adding statistical targets.', 'p2'],
];
const links: [number, number][] = [[0, 1], [1, 2], [2, 3], [0, 4], [1, 3], [5, 7], [6, 7], [6, 5], [8, 9], [9, 10], [11, 8], [8, 10], [4, 3], [7, 3], [10, 3], [11, 10], [0, 2]];

function sample(n: number): GraphData {
  if (n <= ideas.length) return {
    nodes: ideas.slice(0, n).map(([name, statement, board], i) => ({id: `n${i}`, name, statement, aliases: i === 2 ? ['common external tariff', 'CET'] : [], boards: i === 2 ? [board, 'p2'] : [board]})),
    edges: links.filter(([a, b]) => a < n && b < n).map(([a, b], i) => ({from: `n${a}`, to: `n${b}`, kind: i % 3 ? 'requires' : 'supports'})),
  };
  // a bigger graph: the same ideas repeated with a number, linked mostly inside their own cluster in short chains
  const nodes = Array.from({length: n}, (_, i) => { const [name, statement, board] = ideas[(i * 5) % ideas.length]; return {id: `n${i}`, name: i < ideas.length ? name : `${name} (${Math.floor(i / ideas.length) + 1})`, statement, aliases: [], boards: [board]}; });
  const by = new Map<string, number[]>();
  nodes.forEach((v, i) => by.set(v.boards[0], [...(by.get(v.boards[0]) ?? []), i]));
  const edges: GraphData['edges'] = [];
  for (const mine of by.values()) mine.forEach((i, k) => {
    if (k > 0 && k % 5 !== 0) edges.push({from: `n${mine[k - 1]}`, to: `n${i}`, kind: 'requires'});
    if (k > 6 && k % 4 === 0) edges.push({from: `n${mine[k - 7]}`, to: `n${i}`, kind: 'supports'});
  });
  for (let i = 9; i < n; i += 23) edges.push({from: `n${i}`, to: `n${(i + 11) % n}`, kind: 'supports'});
  return {nodes, edges};
}

// Five subjects over five whiteboards, so a subject is never one whiteboard: [name, statement, whiteboard, subjects].
const SUBJECTS = [{id: 'wm', name: 'World models'}, {id: 'ro', name: 'Robotics'}, {id: 'pa', name: 'Physical AI'}, {id: 'me', name: 'Microeconomics'}, {id: 'py', name: 'Python'}];
const subjectPlaces: Place[] = [
  {id: 'train', title: 'Training a world model', kind: 'project'},
  {id: 'read', title: 'Whiteboard', kind: 'whiteboard', test: {id: 'T2', title: 'World Models and Physical AI Reading'}},
  {id: 'robot', title: 'How robots learn to grasp', kind: 'whiteboard'},
  {id: 'pong', title: 'Pong simulator in Python', kind: 'whiteboard'},
  {id: 'econ', title: 'Whiteboard', kind: 'whiteboard', test: {id: 'T3', title: 'ECON1116 Midterm'}},
];
const studied: [string, string, string, string[]][] = [
  ['Latent state compresses the frame', 'A world model encodes each frame into a small latent state and predicts in that space, not in pixels.', 'train', ['wm']],
  ['Dynamics model predicts next latent', 'Given the latent state and an action, the dynamics model predicts the next latent state.', 'train', ['wm']],
  ['Rollouts imagine futures', 'Chaining the dynamics model gives imagined rollouts that a policy can be trained on without the simulator.', 'train', ['wm']],
  ['Compounding error in long rollouts', 'Each predicted step adds error, so long imagined rollouts drift away from what would really happen.', 'train', ['wm']],
  ['Reconstruction loss anchors the latent', 'Decoding the latent back to pixels keeps it tied to what is on screen.', 'train', ['wm']],
  ['Reward head on the latent', 'A small head predicts reward from the latent, so planning never needs the true simulator.', 'train', ['wm']],
  ['Video pretraining for world models', 'Large video sets teach a model how scenes change before any action labels are seen.', 'read', ['wm', 'pa']],
  ['Action-conditioned video prediction', 'Predicting the next frames given an action turns a video model into a simulator.', 'read', ['wm']],
  ['JEPA predicts in embedding space', 'JEPA predicts the embedding of the missing part instead of its pixels, ignoring unpredictable detail.', 'read', ['wm']],
  ['World model as a learned simulator', 'A robot can practise inside its world model when real trials are slow or unsafe.', 'robot', ['wm', 'ro']],
  ['Sim-to-real gap', 'A policy trained in simulation fails on the real robot where the simulator was wrong about contact or friction.', 'robot', ['ro']],
  ['Domain randomisation', 'Varying textures, masses and delays in simulation makes a policy hold up on the real robot.', 'robot', ['ro']],
  ['Grasp success from depth images', 'A network scores candidate grasps from a depth image by how likely each is to hold.', 'robot', ['ro']],
  ['Proprioception closes the loop', 'Joint angles and torques tell the controller what the arm did, not only what it was told to do.', 'robot', ['ro']],
  ['Teleoperation data is expensive', 'Every demonstrated trajectory needs a person at the controls, which caps how much robot data exists.', 'robot', ['ro', 'pa']],
  ['Imitation learning copies demonstrations', 'A policy is fitted to match what a demonstrator did in each state.', 'robot', ['ro']],
  ['Policy outputs action chunks', 'Predicting several actions at once makes motion smoother than predicting one step at a time.', 'robot', ['ro']],
  ['Egocentric human video as robot data', 'Head-mounted video of people shows hands doing tasks at a scale robot data cannot match.', 'read', ['pa']],
  ['Recorder and cameras define the data', 'What a robot can learn is bounded by what the recording rig captures: viewpoints, frame rate and proprioception.', 'read', ['pa']],
  ['Data classified by training signal', 'Datasets split by whether they carry actions, only observations, or language, which decides the loss.', 'read', ['pa']],
  ['Vision-language-action models', 'One network takes images and an instruction and outputs robot actions.', 'read', ['pa', 'ro']],
  ['Embodiment gap', 'A human hand and a gripper move differently, so human video must be mapped onto the robot before it helps.', 'read', ['pa']],
  ['Foundation models need data flywheels', 'Deployed robots collect the data that improves the next model, which favours whoever ships first.', 'read', ['pa']],
  ['Game state as a dictionary', 'The ball and paddles are kept in one dictionary so a step function can return a new state.', 'pong', ['py']],
  ['Step function is pure', 'step(state, action) returns the next state and changes nothing else, so runs can be replayed.', 'pong', ['py']],
  ['Main guard stops import side effects', 'Code under if __name__ == "__main__" runs only when the file is started directly.', 'pong', ['py']],
  ['NumPy array as a frame', 'A 64 by 64 array of numbers is the picture the model sees.', 'pong', ['py']],
  ['Render state to pixel frame', 'A render function turns the simulator state into the 64 by 64 frame the world model is trained on.', 'pong', ['py', 'wm']],
  ['Random policy collects rollouts', 'Random actions fill the first dataset of frames, actions and rewards.', 'pong', ['py', 'wm']],
  ['Seeding makes runs repeatable', 'Fixing the random seed gives the same episode every time, which is what makes a bug findable.', 'pong', ['py']],
  ['Marginal cost', 'Marginal cost is what one more unit adds to total cost.', 'econ', ['me']],
  ['Economies of scale', 'Average cost falls as output grows when fixed costs are spread over more units.', 'econ', ['me']],
  ['Learning curve lowers unit cost', 'Unit cost falls by a steady share each time cumulative output doubles.', 'econ', ['me']],
  ['Price elasticity of demand', 'Elasticity is the percentage change in quantity demanded for a one percent change in price.', 'econ', ['me']],
  ['Consumer surplus', 'Consumer surplus is what buyers would have paid above the price they did pay.', 'econ', ['me']],
  ['Deadweight loss of a tax', 'A tax stops trades that both sides wanted, and that lost surplus goes to nobody.', 'econ', ['me']],
  ['Network effects', 'A product is worth more to each user the more others use it.', 'econ', ['me']],
  ['Robot data has scale economies', 'A fleet that already collects data adds each new hour of it more cheaply than a newcomer can.', 'read', ['pa', 'me']],
];
const studiedLinks: [number, number][] = [[0, 1], [1, 2], [2, 3], [4, 0], [5, 2], [0, 8], [7, 1], [6, 7], [1, 9], [9, 10], [10, 11], [12, 13], [15, 16], [14, 15], [13, 16], [11, 12],
  [17, 21], [18, 19], [19, 20], [21, 20], [14, 17], [22, 37], [20, 16], [6, 17], [23, 24], [24, 27], [26, 27], [24, 29], [27, 0], [28, 2], [25, 23], [28, 29],
  [30, 31], [31, 32], [33, 34], [34, 35], [31, 36], [32, 37], [36, 22], [31, 37], [9, 2], [3, 10]];

// unsorted: that many of the newest ideas have no subject yet, as before the backfill reaches them
function subjects(unsorted: number): GraphData {
  return {
    nodes: studied.map(([name, statement, board, fields], i) => ({id: `k${i}`, name, statement, aliases: [], boards: [board], ...(i < studied.length - unsorted && {fields})})),
    edges: studiedLinks.map(([a, b], i) => ({from: `k${a}`, to: `k${b}`, kind: i % 3 ? 'requires' : 'supports'})),
    fields: SUBJECTS,
  };
}

function Harness() {
  const [only, setOnly] = useState<string | undefined>(q.get('only') ?? undefined);
  const bySubject = q.get('n') === 'subjects', unsorted = Number(q.get('unsorted') ?? 0);
  const data = bySubject ? subjects(unsorted) : sample(Number(q.get('n') ?? 12));
  const log = (...a: unknown[]) => console.log('[graph]', ...a);
  if (bySubject) return (
    <div className="p-app"><main className="p-main" style={q.has('w') ? {flex: 'none', width: Number(q.get('w')), borderInlineEnd: '1px solid var(--line)'} : undefined}>
      <GraphPage data={data} places={subjectPlaces} only={only} onOnly={setOnly} hrefOf={p => `#${p.id}`} open={(p, idea) => log('open', p.id, idea)}
        onAsk={(kind, ask) => log(kind, ask.title, ask.say, ask.tell)} onRename={async (id, name) => { log('rename', id, name); return {id}; }} onMerge={async (from, into) => log('merge', from, into)}
        sort={{running: q.get('sort') === 'running', left: unsorted, total: studied.length, ...(q.get('sort') === 'error' && {error: 'Sorting stopped: the server is not answering.'}), start: () => log('sort')}} />
    </main></div>
  );
  return (
    <div className="p-app"><main className="p-main" style={q.has('w') ? {flex: 'none', width: Number(q.get('w')), borderInlineEnd: '1px solid var(--line)'} : undefined}>
      <GraphPage data={data} places={places} only={only} onOnly={setOnly} hrefOf={p => `#${p.id}`} open={p => console.log('[graph] open', p.id)} />
    </main></div>
  );
}

createRoot(document.getElementById('root')!).render(<Harness />);
