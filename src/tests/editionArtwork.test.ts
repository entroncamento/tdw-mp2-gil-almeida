import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchEditionArtwork, parseEditionArtwork } from '../features/catalogue/services/editionArtwork';
const mbid = '200f0a5a-41c4-49f3-b997-1ef5f975f060';
const row = (id: number, types: string[]) => ({ id, types, approved: true, image: `http://coverartarchive.org/release/${mbid}/${id}.jpg`, thumbnails: {'500': `http://coverartarchive.org/release/${mbid}/${id}-500.jpg`} });
afterEach(()=>vi.unstubAllGlobals());
describe('Edition-specific artwork',()=>{
  it('classifies multi-tagged approved scans without losing order',()=>{ const result = parseEditionArtwork({images:[row(1,['Front','Booklet']),row(2,['Back','Spine']),row(3,['Medium']),row(4,['Booklet']),row(5,['Tray'])]}); expect(result.front?.id).toBe('1'); expect(result.back?.id).toBe('2'); expect(result.disc?.id).toBe('3'); expect(result.booklet.map(s=>s.id)).toEqual(['1','4']); expect(result.spine[0].id).toBe('2'); expect(result.tray[0].id).toBe('5'); });
  it('prefers a 500px preview and upgrades trusted HTTP URLs',()=>{ const result=parseEditionArtwork({images:[row(1,['Front'])]}); expect(result.front?.preview).toBe(`https://coverartarchive.org/release/${mbid}/1-500.jpg`); });
  it('ignores unapproved, duplicate and foreign-host images',()=>{ const result=parseEditionArtwork({images:[row(1,['Front']),row(1,['Front']),{...row(2,['Medium']),approved:false},{...row(3,['Back']),image:'https://example.com/image.jpg'}]}); expect(result.scans).toHaveLength(1); expect(result.disc).toBeUndefined(); });
  it('counts an original only once across duplicate labels, ids and thumbnail sizes',()=>{
    const first = row(1,['Front']);
    const result = parseEditionArtwork({images:[first,row(1,['Booklet']),{...first,id:2,types:['Back'],thumbnails:{'1200':first.image}}]});
    expect(result.scans).toHaveLength(1);
    expect(result.scans[0].types).toEqual(['Front','Booklet','Back']);
  });
  it('limits overlapping manifest requests to three',async()=>{
    const finish: Array<() => void> = [];
    const fetchMock=vi.fn<typeof fetch>(() => new Promise(resolve => finish.push(() => resolve(Response.json({images:[]})))));
    vi.stubGlobal('fetch',fetchMock);
    const requests=Array.from({length:5},()=>fetchEditionArtwork(mbid));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    finish.splice(0,3).forEach(resolve=>resolve());
    await vi.waitFor(()=>expect(fetchMock).toHaveBeenCalledTimes(5));
    finish.forEach(resolve=>resolve());
    await Promise.all(requests);
  });
  it('rejects invalid manifests',()=>{ expect(()=>parseEditionArtwork({})).toThrow('Invalid artwork manifest'); });
  it('treats a 404 as no artwork but preserves 503 as an error',async()=>{ const fetchMock=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(new Response(null,{status:503})); vi.stubGlobal('fetch',fetchMock); expect((await fetchEditionArtwork(mbid)).scans).toEqual([]); await expect(fetchEditionArtwork(mbid)).rejects.toThrow('503'); expect(fetchMock.mock.calls[0][0]).toBe(`https://coverartarchive.org/release/${mbid}`); });
  it('rejects a malformed identifier before contacting the archive',async()=>{ const fetchMock=vi.fn<typeof fetch>(); vi.stubGlobal('fetch',fetchMock); await expect(fetchEditionArtwork('invalid')).rejects.toThrow('Invalid edition identifier'); expect(fetchMock).not.toHaveBeenCalled(); });
});
