import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ffmpeg, Recorder, SHARP } from './recorder';
import { scenes } from './tour';
import { countFailures } from '../vscode-driver/windows';

const filter = process.argv[2] ?? '';
const OUT = join(import.meta.dir, '../demo');
const POSTER_SECONDS = '4';

const names = Object.keys(scenes).filter((name) => name.includes(filter));
const work = await mkdtemp(join(tmpdir(), 'minamo-demo-'));
const clipOf = (name: string) => join(work, `${names.indexOf(name)}.mp4`);

async function secondsOf(clip: string): Promise<number> {
  const options = ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0'];
  return Number(await Bun.$`ffprobe ${options} ${clip}`.text());
}

const jobs = names.map((name) => {
  const { files, args, open, play } = scenes[name];
  return {
    name,
    files,
    args: (dir: string) => [SHARP, ...(args?.(dir) ?? [])],
    async run(code: Parameters<typeof play>[0]) {
      await code.extensionsReady();
      if (open) await code.open(...open);
      const recorder = await Recorder.start(code, join(work, `frames-${names.indexOf(name)}`));
      await play(code, recorder);
      await recorder.finish(clipOf(name));
    },
  };
});

if (await countFailures(jobs, 9500, 2)) process.exit(1);

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await Bun.write(join(work, 'clips.txt'), names.map((_, i) => `file '${i}.mp4'\n`).join(''));
const movie = join(OUT, 'minamo.mp4');
const joining = ['-f', 'concat', '-i', 'clips.txt', '-c', 'copy', '-movflags', '+faststart'];
await ffmpeg(work, ...joining, movie);
await ffmpeg(OUT, '-ss', POSTER_SECONDS, '-i', movie, '-frames:v', '1', 'poster.jpg');

let start = 0;
const chapters: string[] = [];
for (const name of names) {
  const time = `${Math.floor(start / 60)}:${String(Math.floor(start % 60)).padStart(2, '0')}`;
  chapters.push(
    `<li><button type="button" data-start="${start.toFixed(2)}"><time>${time}</time>${name}</button></li>`,
  );
  start += await secondsOf(clipOf(name));
}
const { version } = (await Bun.file(join(import.meta.dir, '../package.json')).json()) as {
  version: string;
};
const page = await Bun.file(join(import.meta.dir, 'demo.html')).text();
await Bun.write(
  join(OUT, 'index.html'),
  page.replace('{{chapters}}', chapters.join('\n')).replace('{{version}}', version),
);
await rm(work, { recursive: true, force: true });
console.log(`${movie}（${Math.round(start)}秒）`);
