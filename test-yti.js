const { Innertube, UniversalCache, Log } = require('youtubei.js');

async function test() {
  const yt = await Innertube.create({
    cache: new UniversalCache(false),
    generate_session_locally: true
  });
  
  try {
    const info = await yt.getBasicInfo('4NRXx6U8ABQ');
    const format = info.chooseFormat({ type: 'audio', quality: 'best' });
    console.log('Stream URL:', format.decipher(yt.session.player));
  } catch(e) {
    console.error(e);
  }
}
test();
