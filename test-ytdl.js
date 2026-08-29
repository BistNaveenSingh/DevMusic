const youtubedl = require('youtube-dl-exec');

async function test() {
  try {
    const output = await youtubedl('scsearch1: Blinding Lights The Weeknd', {
      dumpJson: true,
      noWarnings: true,
      callHome: false,
      noCheckCertificate: true,
    });
    console.log('Success! Stream URL:', output.url.substring(0, 50) + '...');
  } catch (error) {
    console.error('Failed:', error.message);
  }
}
test();
