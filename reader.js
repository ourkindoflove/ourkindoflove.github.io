'use strict';
const dest = new URL('https://room.ourkindoflove.workers.dev');
const path = location.pathname;
if (/^\/(?:posts|locked|categories|chronicle|tags|archives|about|records|exhibitions|page\d+)(?:\/|$)/.test(path)) {
  dest.pathname = path;
}
document.getElementById('reader').href = dest.href;
location.replace(dest.href);
