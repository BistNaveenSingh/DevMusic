const yt = require('youtube-ext');

async function test() {
  try {
    const video = await yt.videoInfo('https://www.youtube.com/watch?v=4NRXx6U8ABQ');
    const format = video.formats.find(f => f.hasAudio && !f.hasVideo);
    console.log('Stream URL:', format?.url);
  } catch(e) {
    console.error(e);
  }
}
test();
