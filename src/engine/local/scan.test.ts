import { describe, expect, test, vi } from 'vitest';
import { walkAudioFiles } from './scan';

const audioFile = (name: string) => new File(['x'], name, { type: 'audio/mpeg' });

const fakeFile = (name: string, getFile: () => Promise<File> = async () => audioFile(name)) =>
    ({
        kind: 'file',
        name,
        getFile,
    }) as unknown as FileSystemFileHandle;

const fakeDirectory = (name: string, values: () => unknown) =>
    ({
        kind: 'directory',
        name,
        values,
    }) as unknown as FileSystemDirectoryHandle;

describe('walkAudioFiles', () => {
    test('skips unreadable files and directories and keeps scanning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const good = fakeFile('good.mp3');
        const longPath = fakeFile('too-long.mp3', async () => {
            throw new DOMException('Not found', 'NotFoundError');
        });
        const child = fakeDirectory('ok', async function* () {
            yield fakeFile('nested.flac');
        });
        const broken = fakeDirectory('broken', () => ({
            next: async () => {
                throw new DOMException('Not found', 'NotFoundError');
            },
        }));
        const root = fakeDirectory('Music', async function* () {
            yield fakeFile('notes.txt');
            yield broken;
            yield child;
            yield longPath;
            yield good;
        });

        const found: string[] = [];
        for await (const { path } of walkAudioFiles(root)) found.push(path);

        expect(found).toEqual(['ok/nested.flac', 'good.mp3']);
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });
});
