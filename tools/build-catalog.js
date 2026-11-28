#!/usr/bin/env node
'use strict';
// Builds the song catalog (catalog/catalog.json): only title, artist, album, length, year, cover link –
// NO audio. Sources (public, no key):
//   • iTunes Search/Lookup API  → songs per artist (length, album, cover, year)
//   • Wikipedia                 → Billboard Year-End Hot 100 (1970–today), number-one hits in Germany (1990–today)
//   • Apple charts (RSS)        → current top 100 US / DE / UK
// Usage:  node tools/build-catalog.js            (takes a while, continues after an interruption)
// Intermediate results are kept in the cache folder (CATALOG_CACHE, default tools/.cache).

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CACHE = process.env.CATALOG_CACHE || path.join(__dirname, '.cache');
const OUT = path.join(ROOT, 'catalog', 'catalog.json');
const UA = 'Sirtify/1.0 (private music player; catalog builder, metadata only)';
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(path.dirname(OUT), { recursive: true });

// ------------------------------------------------------------------ Artist lists
const US = `Drake|Katy Perry|Taylor Swift|Ariana Grande|Justin Bieber|The Weeknd|Rihanna|Beyoncé|Eminem|Kanye West|Kendrick Lamar|Travis Scott|Post Malone|Billie Eilish|Dua Lipa|Ed Sheeran|Bruno Mars|Lady Gaga|Adele|Selena Gomez|Miley Cyrus|Demi Lovato|Shawn Mendes|Charlie Puth|Harry Styles|Olivia Rodrigo|SZA|Doja Cat|Cardi B|Nicki Minaj|Megan Thee Stallion|Lizzo|Lil Nas X|Lil Wayne|Future|Migos|21 Savage|Metro Boomin|J. Cole|Jay-Z|50 Cent|Snoop Dogg|Dr. Dre|Ludacris|T.I.|Nelly|Usher|Chris Brown|Ne-Yo|Trey Songz|Bryson Tiller|Frank Ocean|Childish Gambino|Tyler, The Creator|A$AP Rocky|Playboi Carti|Lil Baby|DaBaby|Roddy Ricch|Lil Uzi Vert|Juice WRLD|XXXTENTACION|Mac Miller|Logic|Machine Gun Kelly|Macklemore & Ryan Lewis|Flo Rida|Pitbull|Akon|Sean Paul|Black Eyed Peas|will.i.am|David Guetta|Calvin Harris|Avicii|Swedish House Mafia|Zedd|The Chainsmokers|Marshmello|Martin Garrix|Tiësto|Kygo|Alan Walker|Diplo|Major Lazer|DJ Snake|Clean Bandit|Rudimental|Disclosure|Daft Punk|Justin Timberlake|Britney Spears|Christina Aguilera|Jennifer Lopez|Shakira|Pink|Kelly Clarkson|Avril Lavigne|Alicia Keys|Mariah Carey|Whitney Houston|Celine Dion|Michael Jackson|Prince|Madonna|Janet Jackson|Backstreet Boys|NSYNC|Spice Girls|Destiny's Child|TLC|Usher|Outkast|Lauryn Hill|Fugees|Tupac|The Notorious B.I.G.|Nas|Wu-Tang Clan|Coldplay|Imagine Dragons|Maroon 5|OneRepublic|Twenty One Pilots|Fall Out Boy|Panic! At The Disco|Paramore|Green Day|Blink-182|Linkin Park|Nickelback|Foo Fighters|Red Hot Chili Peppers|Kings of Leon|The Killers|Arctic Monkeys|Muse|Radiohead|U2|Oasis|Queen|The Beatles|The Rolling Stones|Led Zeppelin|Pink Floyd|AC/DC|Metallica|Guns N' Roses|Bon Jovi|Aerosmith|Nirvana|Pearl Jam|Fleetwood Mac|Eagles|Elton John|Billy Joel|Bruce Springsteen|Bob Dylan|David Bowie|Phil Collins|Michael Bolton|Journey|Toto|Survivor|Europe|Lionel Richie|Stevie Wonder|Marvin Gaye|Bee Gees|ABBA|Depeche Mode|a-ha|Duran Duran|Cyndi Lauper|Tina Turner|George Michael|Wham!|Rick Astley|Bill Withers|Earth, Wind & Fire|Kool & The Gang|Neil Diamond|Frank Sinatra|Louis Armstrong|Elvis Presley|Johnny Cash|Luke Combs|Morgan Wallen|Luke Bryan|Florida Georgia Line|Zach Bryan|Chris Stapleton|Kane Brown|Blake Shelton|Carrie Underwood|Shania Twain|Dolly Parton|Kenny Rogers|Garth Brooks|Tim McGraw|Sam Hunt|Bad Bunny|J Balvin|Daddy Yankee|Ozuna|Maluma|Karol G|Enrique Iglesias|Ricky Martin|Luis Fonsi|Anitta|Rosalía|Camila Cabello|Sam Smith|Lewis Capaldi|Tom Odell|James Arthur|George Ezra|Calum Scott|Jason Derulo|Meghan Trainor|Sia|Lorde|Halsey|Khalid|Lauv|Bebe Rexha|Ellie Goulding|Rita Ora|Jess Glynne|Sabrina Carpenter|Chappell Roan|Tate McRae|Gracie Abrams|Teddy Swims|Noah Kahan|Hozier|Glass Animals|Tame Impala|Mgmt|Gotye|Fun.|The Lumineers|Mumford & Sons|Passenger|Jason Mraz|John Legend|Maxwell|D'Angelo|Jill Scott|Erykah Badu|Summer Walker|Kehlani|H.E.R.|Jhené Aiko|Brent Faiyaz|Giveon|Don Toliver|Gunna|Young Thug|Quavo|Offset|Takeoff|Lil Durk|Polo G|NBA YoungBoy|Pop Smoke|Jack Harlow|Lil Tecca|Yeat|Ice Spice|GloRilla|Latto|Saweetie|City Girls|Flo Milli|Joji|Rex Orange County|Steve Lacy|Daniel Caesar|Metro Boomin|Kodak Black|Fetty Wap|Rae Sremmurd|Desiigner|Silento|Soulja Boy|Lil Jon|Missy Elliott|Timbaland|Pharrell Williams|Nile Rodgers|Robin Thicke|Mark Ronson|Wiz Khalifa|Big Sean|Chance the Rapper|Ty Dolla $ign|Mike Posner|Gym Class Heroes|Train|Daughtry|Hoobastank|3 Doors Down|Creed|Matchbox Twenty|Counting Crows|Goo Goo Dolls|Sugar Ray|Smash Mouth|Third Eye Blind|Eiffel 65|Vengaboys|Aqua|Haddaway|Snap!|2 Unlimited|Dr. Alban|Culture Beat|Ace of Base|Cascada|Basshunter|Alexandra Stan|Inna|Tinie Tempah|Dizzee Rascal|Stormzy|Dave|Central Cee|Ed Sheeran|Jonas Brothers|One Direction|5 Seconds of Summer|Little Mix|Fifth Harmony|Zayn|Louis Tomlinson|Niall Horan|Liam Payne|Troye Sivan|Conan Gray|Benson Boone|Djo|Gigi Perez|Alex Warren|Sombr|Ravyn Lenae|Kendrick Lamar|Lana Del Rey|The 1975|Sleeping At Last|Natasha Bedingfield|Leona Lewis|Duffy|Amy Winehouse|Florence + the Machine|Bastille|Alt-J|Years & Years|Foster the People|Capital Cities|Walk the Moon|Portugal. The Man|Of Monsters and Men|The Script|Snow Patrol|Keane|Jack Johnson|Colbie Caillat|Michael Bublé|Norah Jones|Josh Groban|Andrea Bocelli|Sarah Brightman`.split('|');
const DE = `Helene Fischer|Rammstein|Cro|Apache 207|Capital Bra|Sido|Bushido|Peter Fox|Seeed|Mark Forster|Sarah Connor|Lena|Tokio Hotel|Die Ärzte|Die Toten Hosen|Silbermond|Namika|Kontra K|Luciano|Shindy|Farid Bang|Kollegah|Haftbefehl|RIN|Bonez MC|LX|Nena|Herbert Grönemeyer|Udo Lindenberg|Andreas Gabalier|Max Giesinger|Lary|Ayliva|badmómzjay|Zartmann|Material Girl|Wincent Weiss|Clueso|Johannes Oerding|Revolverheld|Juli|Wir sind Helden|Sportfreunde Stiller|Fettes Brot|Die Fantastischen Vier|Marteria|Casper|Kraftklub|AnnenMayKantereit|Alligatoah|Tim Bendzko|Andreas Bourani|Philipp Poisel|Nico Santos|Robin Schulz|Felix Jaehn|Alle Farben|Topic|Zedd|Lost Frequencies|Gestört aber GeiL|Mero|Samra|Ufo361|Eno|Nimo|Ski Aggu|Joost|Shirin David|Loredana|Lune|Pashanim|Reezy|Nina Chuba|Led Zeppelin|Scorpions|Modern Talking|Boney M.|Snap!|Culcha Candela|Mr. President|Sasha|Xavier Naidoo|Die Prinzen|Rosenstolz|Ich + Ich|Pur|Marius Müller-Westernhagen|Peter Maffay|Andrea Berg|Roland Kaiser|Beatrice Egli|Michael Wendler|Giovanni Zarrella|Vanessa Mai|Florian Silbereisen|Kerstin Ott|Mike Singer|Ofenbach|Ben Zucker|Lea|Leony|Alvaro Soler|Joris|Provinz|Bausa|Trettmann|Gringo|Cro|Genetikk|Prinz Pi|Kool Savas|Eko Fresh|Azad|Jan Delay|Dendemann|Moop Mama|Mia.|Reamonn|Rosenstolz|Echt|No Angels|Monrose|Sandra|Right Said Fred|Alphaville|Nena|Falco|Opus|Ideal|Trio|Nino de Angelo|Die Ärzte`.split('|');

const US2 = `Lil Pump|Ski Mask the Slump God|Trippie Redd|Lil Skies|Lil Mosey|Internet Money|Blueface|Tory Lanez|Fivio Foreign|Lil Tjay|42 Dugg|Moneybagg Yo|Key Glock|Young Dolph|Gucci Mane|Rick Ross|2 Chainz|Chief Keef|Waka Flocka Flame|Yo Gotti|Meek Mill|Fabolous|Jeezy|Ja Rule|DMX|Ice Cube|N.W.A|Eazy-E|Run-DMC|LL Cool J|Beastie Boys|Public Enemy|Naughty by Nature|Salt-N-Pepa|MC Hammer|Vanilla Ice|Coolio|Warren G|Bone Thugs-N-Harmony|Mase|Busta Rhymes|Method Man|Redman|Mobb Deep|Ghostface Killah|Rakim|A Tribe Called Quest|De La Soul|Common|Mos Def|Talib Kweli|Kid Cudi|B.o.B|Tyga|YG|Kid Ink|Jeremih|Bobby Shmurda|Rich Homie Quan|Denzel Curry|JID|Baby Keem|Lil Yachty|Lil Dicky|G-Eazy|Russ|NF|Wale|Kevin Gates|Rod Wave|Lil Peep|Sheck Wes|Tee Grizzley|Kyle|Cordae|Doechii|Sexyy Red|Nardo Wick|Sleepy Hallow|Burna Boy|Wizkid|Davido|Tems|Rema|Tyla|Ayra Starr|Ciara|Fergie|Nelly Furtado|Gwen Stefani|No Doubt|Mya|Brandy|Monica|Aaliyah|Ashanti|Keyshia Cole|Mary J. Blige|Toni Braxton|Boyz II Men|Jodeci|Joe|Mario|Omarion|B2K|Chingy|Bow Wow|Tinashe|Jessie J|Hilary Duff|Ashlee Simpson|Vanessa Hudgens|Jordin Sparks|Carly Rae Jepsen|Charli XCX|Kesha|Jessie Ware|Anne-Marie|Zara Larsson|Tove Lo|Ava Max|Becky G|Normani|Cheat Codes|Jax Jones|Joel Corry|Meduza|Purple Disco Machine|Fred again..|Skrillex|Deadmau5|Axwell|Steve Aoki|Hardwell|Armin van Buuren|Afrojack|Nicky Romero|R3HAB|Galantis|Kungs|Jonas Blue|Sigala|Tom Walker|Dermot Kennedy|Tom Grennan|Sam Fender|Stephen Sanchez|Lizzy McAlpine|Mitski|Phoebe Bridgers|Finneas|girl in red|Clairo|beabadoobee|Dominic Fike|Jeremy Zucker|Chelsea Cutler|Surf Mesa|Powfu|blackbear|YUNGBLUD|Bring Me The Horizon|Pierce The Veil|My Chemical Romance|Simple Plan|Good Charlotte|Sum 41|Avenged Sevenfold|Disturbed|Slipknot|System of a Down|Korn|Limp Bizkit|Rage Against the Machine|Evanescence|Papa Roach|Breaking Benjamin|Three Days Grace|Seether|Shinedown|Godsmack|Staind|Soundgarden|Alice in Chains|Stone Temple Pilots|Weezer|Blur|The Cure|The Smiths|The Clash|Ramones|Sex Pistols|The Police|Sting|Dire Straits|Genesis|Rod Stewart|Eric Clapton|Santana|Van Halen|Def Leppard|Mötley Crüe|Poison|Whitesnake|KISS|Alice Cooper|Ozzy Osbourne|Black Sabbath|Iron Maiden|Judas Priest|Deep Purple|The Who|The Doors|Jimi Hendrix|Creedence Clearwater Revival|The Beach Boys|Simon & Garfunkel|Carole King|Carpenters|Stevie Nicks|Heart|Pat Benatar|Blondie|Pretenders|Eurythmics|Soft Cell|Pet Shop Boys|Erasure|The Human League|Tears for Fears|Simple Minds|INXS|Men at Work|Hall & Oates|Huey Lewis & The News|Starship|Bryan Adams|Meat Loaf|Roxette|Chicago|Foreigner|REO Speedwagon|Boston|Kansas|Styx|Lynyrd Skynyrd|ZZ Top|Tom Petty|Neil Young|Cat Stevens|James Taylor|Don McLean|Barry White|Donna Summer|Gloria Gaynor|Chic|Diana Ross|The Supremes|Four Tops|The Temptations|Aretha Franklin|Otis Redding|Sam Cooke|Ray Charles|Ben E. King|Nat King Cole|Dean Martin|Tony Bennett|Bobby Darin|Buddy Holly|Chuck Berry|Little Richard|Jerry Lee Lewis|Roy Orbison|The Fray|Jimmy Eat World|Taking Back Sunday|The All-American Rejects|Plain White T's|Cobra Starship|Lifehouse|Michelle Branch|Vanessa Carlton|Jewel|Alanis Morissette|Sheryl Crow|Fiona Apple|Dido|Sarah McLachlan|Enya|Lenny Kravitz|Seal|Craig David|Blue|Westlife|Boyzone|Take That|Robbie Williams|Ronan Keating|98 Degrees|O-Town|Hanson|Jesse McCartney|Aaron Carter|Sean Kingston|Jay Sean|Taio Cruz|Lloyd|DJ Khaled|French Montana|Lil' Kim|Foxy Brown|Eve|Trina|Remy Ma|Coi Leray|Mulatto|Rico Nasty|Thomas Rhett|Dan + Shay|Maren Morris|Kacey Musgraves|Miranda Lambert|Jason Aldean|Keith Urban|Brad Paisley|Eric Church|Chase Rice|Jordan Davis|Cole Swindell|Old Dominion|Lady A|Little Big Town|Brooks & Dunn|Alan Jackson|George Strait|Reba McEntire|Faith Hill|LeAnn Rimes|Jelly Roll|Bailey Zimmerman|Parker McCollum|Tyler Childers|Shaboozey|Lainey Wilson|Megan Moroney|Romeo Santos|Prince Royce|Marc Anthony|Don Omar|Wisin & Yandel|Nicky Jam|Farruko|Rauw Alejandro|Myke Towers|Feid|Peso Pluma|Gloria Estefan|Los del Río|Julio Iglesias|Camilo|Sebastián Yatra|Manuel Turizo|Bizarrap|Quevedo|Anuel AA|BTS|BLACKPINK|PSY|Stray Kids|NewJeans|Bob Marley & The Wailers|Shaggy|Damian Marley|UB40|Cher|Bonnie Tyler|Kylie Minogue|Sophie Ellis-Bextor|Natalie Imbruglia|Lighthouse Family|Faithless|The Prodigy|The Chemical Brothers|Fatboy Slim|Moby|Basement Jaxx|Eric Prydz|Benny Benassi|Bob Sinclar|Mousse T.|Modjo|Cassius|Zayn|Ne-Yo|Rae Sremmurd|Lil Nas X|Don Toliver|Trippie Redd|Machine Gun Kelly|Lauv|Post Malone|Mark Ronson|The Neighbourhood|Cage the Elephant|Black Keys|The Black Keys|Gorillaz|Franz Ferdinand|The Strokes|Vampire Weekend|Two Door Cinema Club|Bastille|Royal Blood|Wolf Alice|Måneskin|Alessia Cara|Kelsea Ballerini|Carly Pearce|Hardy|Riley Green|Dustin Lynch|Brett Young|Russell Dickerson|Tyler Hubbard|Cody Johnson|Koe Wetzel|Jon Pardi|Dierks Bentley|Toby Keith|Trace Adkins|Lee Greenwood|Charlie Daniels Band|Tim McGraw|Vince Gill|Randy Travis|Willie Nelson|Waylon Jennings|Merle Haggard|Hank Williams|Patsy Cline|Loretta Lynn|Tammy Wynette|Glen Campbell|John Denver|Mac DeMarco|Tyler The Creator|Anderson .Paak|Silk Sonic|Bruno Mars|Jacob Collier|Leon Bridges|Lucky Daye|Chris Brown|Usher|Mary Mary|Kirk Franklin|Lecrae|Daryl Hall & John Oates|Tones and I|Gigi D'Agostino|Stromae|Lukas Graham|Mabel|Birdy|James Bay|Sam Ryder|Rag'n'Bone Man|Jorja Smith|RAYE|Olivia Dean|Myles Smith|Mr. Probz|Sigrid`.split('|');
const DE2 = `Kummer|Ahzumjot|Majan|Dardan|Kurdo|Sero El Mero|Azet|Zuna|Samy Deluxe|Absolute Beginner|Freundeskreis|Sabrina Setlur|Curse|Afrob|Torch|Max Herre|Joy Denalane|Cassandra Steen|Glashaus|Tic Tac Toe|Fünf Sterne deluxe|Fler|B-Tight|Kitty Kat|Silla|Deichkind|Beginner|Tua|Marsimoto|Chefket|Kay One|Massiv|Animus|Celo & Abdi|Olexesh|Hanybal|Domiziana|Layla|Paula Hartmann|badmómzjay|Tream|Haiyti|Kalazh44|Bukahara|Max Raabe|Annett Louisan|Alexa Feser|Faber|Bosse|Philipp Dittberner|Lukas Rieger|Mike Candys|Kim Petras|Giant Rooks|Milky Chance|Bela B|Beatsteaks|Broilers|Böhse Onkelz|Frei.Wild|Unheilig|Eisbrecher|Oomph!|Subway to Sally|In Extremo|Schandmaul|Scooter|Blank & Jones|Paul van Dyk|Paul Kalkbrenner|Boys Noize|Moderat|Apparat|Modeselektor|Sven Väth|Westbam|Marusha|Sash!|Real McCoy|La Bouche|Masterboy|Captain Hollywood Project|Loft|Fun Factory|Jürgen Drews|Mickie Krause|Ikke Hüftgold|Peter Wackel|Lorenz Büffel|Mia Julia|DJ Ötzi|Udo Jürgens|Reinhard Mey|Klaus Lage|BAP|Münchener Freiheit|Karat|Puhdys|City|Silly|Fury in the Slaughterhouse|Wolfgang Petry|Matthias Reim|Howard Carpendale|Heino|Vicky Leandros|Nana Mouskouri|Dieter Bohlen|Blue System|Chris Norman|C. C. Catch|Fancy|Bad Boys Blue|Cinema Bizarre|Lena Meyer-Landrut|Mando Diao|Tim Bendzko|Kris Kross Amsterdam|Purple Disco Machine|Felix Jaehn|Zoe Wees|Alice Merton|Álvaro Soler|Madeline Juno|Ofenbach|Oliver Koletzki|Robin Schulz|Gzuz|187 Strassenbande|SSIO|Hustensaft Jüngling|Yung Hurn|RAF Camora|Bonez MC & RAF Camora|Ufo361|Monet192|Sugar MMFK|Jamule|Fynn Kliemann`.split('|');

const uniq = (a) => [...new Set(a.map((x) => x.trim()).filter(Boolean))];
const known = new Set([...uniq(US), ...uniq(DE)].map((x) => x.toLowerCase()));
const fresh = (list) => uniq(list).filter((x) => !known.has(x.toLowerCase()) && known.add(x.toLowerCase()));
const ARTISTS = [...uniq(US).map((n) => ({ n, c: 'US' })), ...uniq(DE).map((n) => ({ n, c: 'DE' })),
  ...fresh(US2).map((n) => ({ n, c: 'US' })), ...fresh(DE2).map((n) => ({ n, c: 'DE' }))];
const DE_ALL = [...DE, ...DE2];
const US_ALL = [...US, ...US2];

// ------------------------------------------------------------------ Helpers
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const key = (s) => crypto.createHash('md5').update(s).digest('hex');
const crypto = require('crypto');

async function getJson(url, { cacheKey, gapMs = 0, host = 'x' } = {}) {
  const f = path.join(CACHE, (cacheKey || key(url)) + '.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  for (let i = 0; i < 6; i++) {
    const wait = (getJson.next[host] || 0) - Date.now();
    if (wait > 0) await sleep(wait);
    getJson.next[host] = Date.now() + gapMs;
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
      if (r.status === 429 || r.status === 403 || r.status >= 500) { await sleep(15000 * (i + 1)); getJson.next[host] = Date.now() + 30000; continue; }
      if (!r.ok) return null;
      const j = await r.json();
      fs.writeFileSync(f, JSON.stringify(j));
      return j;
    } catch (e) { await sleep(5000 * (i + 1)); }
  }
  return null;
}
getJson.next = {};

// clean up titles; don't even take in live/karaoke/instrumental versions
function cleanTitle(t) {
  let s = String(t || '').trim();
  if (/\b(karaoke|tribute|instrumental|made famous|originally performed|cover version|8-bit|lullaby|ringtone)\b/i.test(s)) return null;
  if (/[([]\s*(live|acoustic live|unplugged)\b/i.test(s) || /\blive (at|from|in)\b/i.test(s)) return null;
  s = s.replace(/\s*[([]\s*(?:\d{4}\s+)?(?:remaster(?:ed)?(?:\s+\d{4})?|deluxe(?: edition)?|bonus track|explicit|clean|album version|single version|radio edit|mono|stereo)\s*[)\]]/gi, '');
  s = s.replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster(?:ed)?(?:\s+\d{4})?|single version|radio edit|album version|bonus track|mono|stereo)$/i, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s || null;
}

const coverUrl = (u) => (u ? String(u).replace(/\/\d+x\d+bb\./, '/200x200bb.') : '');

// ------------------------------------------------------------------ Collection
const all = new Map(); // norm(artist|title) → entry
// no spoken content and nothing long: podcasts, radio plays, comedy, children's songs, DJ mixes, anything over 12 minutes
const NOT_MUSIC_GENRE = /spoken|comedy|h[öo]rspiel|h[öo]rbuch|audiobook|podcast|children|kinder/i;
const NOT_MUSIC_TITLE = /continuous (dj )?mix|mastermix|non-?stop (live|mix)|\bpodcast\b/i;
function add({ artist, title, album = '', dur = 0, cover = '', year = 0, tag, genre = '', hit = false }) {
  if (dur > 12 * 60 || NOT_MUSIC_GENRE.test(genre) || NOT_MUSIC_TITLE.test(String(title))) return;
  title = cleanTitle(title);
  artist = String(artist || '').replace(/\s+/g, ' ').trim();
  if (!title || !artist) return;
  const k = norm(artist.split(/,| featuring | feat\.? | & /i)[0]) + '|' + norm(title.replace(/\s*[([].*?[)\]]/g, ''));
  const old = all.get(k);
  if (!old) { all.set(k, { artist, title, album, dur, cover, year, genre, hit, tags: tag ? [tag] : [] }); return; }
  if (!old.dur && dur) old.dur = dur;
  if (!old.cover && cover) old.cover = cover;
  if (!old.album && album) old.album = album;
  if (!old.year && year) old.year = year;
  if (!old.genre && genre) old.genre = genre;
  if (hit) old.hit = true;
  if (tag && !old.tags.includes(tag)) old.tags.push(tag);
}

async function fromArtists() {
  let n = 0;
  for (const a of ARTISTS) {
    n++;
    const s = await getJson(`https://itunes.apple.com/search?term=${encodeURIComponent(a.n)}&entity=musicArtist&limit=5&country=${a.c}`, { cacheKey: 'artist-' + a.c + '-' + key(a.n), gapMs: 3200, host: 'itunes' });
    const hit = s && (s.results || []).find((r) => norm(r.artistName) === norm(a.n)) || (s && (s.results || [])[0]);
    if (!hit || !hit.artistId) { console.log(`[${n}/${ARTISTS.length}] ${a.n}: no artist found`); continue; }
    if (norm(hit.artistName) !== norm(a.n) && !norm(hit.artistName).includes(norm(a.n)) && !norm(a.n).includes(norm(hit.artistName))) { console.log(`[${n}/${ARTISTS.length}] ${a.n}: uncertain match "${hit.artistName}" – skipped`); continue; }
    const l = await getJson(`https://itunes.apple.com/lookup?id=${hit.artistId}&entity=song&limit=200&country=${a.c}`, { cacheKey: 'songs-' + a.c + '-' + hit.artistId, gapMs: 3200, host: 'itunes' });
    const songs = ((l && l.results) || []).filter((r) => r.kind === 'song' && r.trackName);
    // order of the iTunes answer = most popular first → the first 25 count as "well-known"
    songs.forEach((r, ix) => add({ artist: r.artistName, title: r.trackName, album: r.collectionName, dur: Math.round((r.trackTimeMillis || 0) / 1000), cover: coverUrl(r.artworkUrl100), year: r.releaseDate ? +r.releaseDate.slice(0, 4) : 0, tag: a.n, genre: r.primaryGenreName || '', hit: ix < 25 }));
    console.log(`[${n}/${ARTISTS.length}] ${a.n}: ${songs.length} songs (total ${all.size})`);
    if (n % 15 === 0) write(); // save progress – so the catalog can be used at any time
  }
}

const stripHtml = (h) => String(h || '').replace(/<sup[\s\S]*?<\/sup>/g, '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#91;|&#93;/g, '').replace(/\s+/g, ' ').trim();

async function fromYearEnd() {
  const thisYear = new Date().getFullYear();
  for (let y = 1970; y <= thisYear; y++) {
    const j = await getJson(`https://en.wikipedia.org/w/api.php?action=parse&page=Billboard_Year-End_Hot_100_singles_of_${y}&prop=text&format=json&formatversion=2&redirects=1`, { cacheKey: 'ye-' + y, gapMs: 1200, host: 'wiki' });
    const html = j && j.parse && j.parse.text;
    if (!html) { console.log('Year-end charts', y, ': not available'); continue; }
    let n = 0;
    for (const m of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => stripHtml(c[1]));
      if (cells.length < 3 || !/^\d{1,3}$/.test(cells[0])) continue;
      const title = cells[1].replace(/^"|"$/g, '').replace(/^“|”$/g, '');
      const artist = cells[2].replace(/\s+(?:featuring|feat\.?|with)\s+/gi, ', ').replace(/\s+and\s+/gi, ' & ');
      if (title && artist) { add({ artist, title, year: y, tag: 'Jahrescharts ' + y, hit: true }); n++; }
    }
    console.log('Year-end charts', y, n, 'songs (total', all.size + ')');
  }
}

async function fromGermanNo1() {
  const thisYear = new Date().getFullYear();
  // split cells with a line break/<small> part (authors): the title comes first, then "Musik: …; Text: …"
  const cell = (h) => stripHtml(String(h).replace(/<br\s*\/?>|<small[^>]*>|<\/small>|<span class="[^"]*"[^>]*>(?=Musik)/gi, '¦'));
  for (let y = 1990; y <= thisYear; y++) {
    const j = await getJson(`https://de.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent('Liste der Nummer-eins-Hits in Deutschland (' + y + ')')}&prop=text&format=json&formatversion=2&redirects=1`, { cacheKey: 'denr1-' + y, gapMs: 1200, host: 'wiki' });
    const html = j && j.parse && j.parse.text;
    if (!html) continue;
    let n = 0;
    for (const t of html.matchAll(/<table[\s\S]*?<\/table>/g)) {
      const rows = [...t[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => cell(c[1])));
      const head = rows.find((r) => r.some((c) => /^Interpret/i.test(c)) && r.some((c) => /^Titel/i.test(c)));
      if (!head) continue;
      // the album list has the same columns, but without "Autor" – only take the singles table.
      if (!head.some((c) => /Autor/i.test(c))) continue;
      const ia = head.findIndex((c) => /^Interpret/i.test(c)), it = head.findIndex((c) => /^Titel/i.test(c));
      for (const r of rows) {
        if (r === head || r.length < head.length) continue;
        const artist = (r[ia] || '').split('¦')[0].trim();
        let title = (r[it] || '').split('¦')[0].trim();
        title = title.replace(/\s*(?:Musik|Text)(?: und Text)?:.*$/i, '').trim();
        if (artist && title && title.length < 70 && !/^(Interpret|Titel)/i.test(artist)) { add({ artist: artist.replace(/\s+(?:feat\.?|featuring|&)\s+/i, ', '), title, year: y, tag: 'Deutsche Nr.-1-Hits', hit: true }); n++; }
      }
      break; // only the first (singles) table per year
    }
    if (n) console.log('German number-one hits', y, n, 'songs (total', all.size + ')');
  }
}

async function fromGenreCharts() {
  const G = { 14: 'Pop', 18: 'Hip-Hop/Rap', 15: 'R&B/Soul', 21: 'Rock', 6: 'Country', 17: 'Dance', 7: 'Electronic', 20: 'Alternative', 12: 'Latin' };
  const plan = { us: Object.keys(G), de: Object.keys(G), gb: ['14', '18', '15', '21', '17'] };
  const month = new Date().toISOString().slice(0, 7);
  for (const [c, gs] of Object.entries(plan)) {
    for (const g of gs) {
      const j = await getJson(`https://itunes.apple.com/${c}/rss/topsongs/limit=200/genre=${g}/json`, { cacheKey: `chart-${c}-g${g}-${month}`, gapMs: 3200, host: 'itunes' });
      const e = (j && j.feed && j.feed.entry) || [];
      for (const x of e) add({ artist: x['im:artist'] && x['im:artist'].label, title: x['im:name'] && x['im:name'].label, album: x['im:collection'] && x['im:collection']['im:name'] && x['im:collection']['im:name'].label, cover: coverUrl(x['im:image'] && x['im:image'][2] && x['im:image'][2].label), tag: `Charts ${G[g]} ${c.toUpperCase()}`, genre: (x.category && x.category.attributes && x.category.attributes.term) || G[g], hit: true });
      console.log('Genre charts', c, G[g], e.length, '(total', all.size + ')');
    }
  }
}

async function fromCharts() {
  for (const c of ['us', 'de', 'gb']) {
    const j = await getJson(`https://itunes.apple.com/${c}/rss/topsongs/limit=100/json`, { cacheKey: 'chart-' + c + '-' + new Date().toISOString().slice(0, 7), gapMs: 3200, host: 'itunes' });
    const e = (j && j.feed && j.feed.entry) || [];
    for (const x of e) add({ artist: x['im:artist'] && x['im:artist'].label, title: x['im:name'] && x['im:name'].label, album: x['im:collection'] && x['im:collection']['im:name'] && x['im:collection']['im:name'].label, cover: coverUrl(x['im:image'] && x['im:image'][2] && x['im:image'][2].label), tag: 'Aktuelle Charts ' + c.toUpperCase(), genre: (x.category && x.category.attributes && x.category.attributes.term) || '', hit: true });
    console.log('Charts', c, e.length, '(total', all.size + ')');
  }
}

function write() {
  const primary = (a) => norm(String(a).split(/,| featuring | feat\.? | & /i)[0]);
  // genre per main artist = most frequent genre of their iTunes songs; this way year-end chart entries get one too
  const votes = new Map();
  for (const t of all.values()) if (t.genre) { const p = primary(t.artist); const m = votes.get(p) || new Map(); m.set(t.genre, (m.get(t.genre) || 0) + 1); votes.set(p, m); }
  const artistGenre = new Map([...votes].map(([p, m]) => [p, [...m].sort((x, y) => y[1] - x[1])[0][0]]));
  // German artists = only in the German list (not also in the US list) → for "same market" recommendations
  const usNames = new Set(uniq(US_ALL).map(norm));
  const deOnly = new Set(uniq(DE_ALL).map(norm).filter((n) => !usNames.has(n)));
  const genres = [];
  const gIdx = new Map();
  const covers = [];
  const cIdx = new Map();
  let withGenre = 0;
  const tracks = [...all.values()].map((t) => {
    let ci = -1;
    if (t.cover) { if (!cIdx.has(t.cover)) { cIdx.set(t.cover, covers.length); covers.push(t.cover); } ci = cIdx.get(t.cover); }
    const g = t.genre || artistGenre.get(primary(t.artist)) || '';
    let gi = -1;
    if (g) { if (!gIdx.has(g)) { gIdx.set(g, genres.length); genres.push(g); } gi = gIdx.get(g); withGenre++; }
    return [t.artist, t.title, t.album || '', t.dur || 0, ci, t.year || 0, gi, t.hit ? 1 : 0, deOnly.has(primary(t.artist)) ? 1 : 0];
  });
  fs.writeFileSync(OUT, JSON.stringify({ v: 3, built: new Date().toISOString().slice(0, 10), covers, genres, tracks }));
  console.log(`Written: ${tracks.length} songs (${withGenre} with a genre, ${genres.length} genres), ${covers.length} covers → ${OUT} (${(fs.statSync(OUT).size / 1048576).toFixed(2)} MB)`);
}

(async () => {
  const only = process.argv[2];
  if (!only || only === 'charts') { await fromCharts(); await fromGenreCharts(); }
  if (!only || only === 'year') await fromYearEnd();
  if (!only || only === 'de') await fromGermanNo1();
  if (!only || only === 'artists') await fromArtists();
  write();
})().catch((e) => { console.error(e); process.exit(1); });
