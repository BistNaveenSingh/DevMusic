const SoundCloud = require('soundcloud-scraper');
const client = new SoundCloud.Client();

async function test() {
  try {
    console.log('Searching SoundCloud...');
    const result = await client.search('Blinding Lights The Weeknd', 'track');
    console.log('Result length:', result.length);
    if (result.length > 0) {
      console.log('Found:', result[0].title);
      console.log('URL:', result[0].url);
      const song = await client.getSongInfo(result[0].url);
      console.log('Stream URL:', song.streamURL);
    }
  } catch(e) {
    console.error(e);
  }
}
test();
