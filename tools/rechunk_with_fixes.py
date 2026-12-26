#!/usr/bin/env python3
"""Apply feedback-sweep fixes and re-chunk against the fixed full template."""
import glob, json, os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CH = os.path.join(ROOT, 'tools', 'chunks')

# 1) Preserve all existing translations keyed by path
existing = {}
for f in sorted(glob.glob(os.path.join(CH, 'zh_*.json'))):
    for e in json.load(open(f, encoding='utf-8')):
        existing[tuple(e['path'])] = e['zh']

# 2) Translations for the 61 newly discovered display strings (keyed by English source)
FIXES = {
    # Enemy names
    'Sewer Rat': '下水道老鼠',
    'Plague Rat': '疫病鼠',
    'Giant Rat': '巨鼠',
    'Giant Rat (Juiced)': '巨鼠（强化）',
    'Rival Applicant': '竞争考生',
    'Exam Golem': '考试魔像',
    'Goblin Scout': '哥布林斥候',
    'Goblin Guard': '哥布林守卫',
    'Goblin Mob': '哥布林暴徒',
    'Goblin Brute': '哥布林壮汉',
    'Goblin Chieftain': '哥布林首领',
    'Giant Centipede': '巨型蜈蚣',
    'Subway Goblins': '地铁哥布林',
    'Tunnel Rats': '隧道鼠群',
    'Gate Conductor': '闸机检票员',
    'Cave Bats': '洞穴蝙蝠',
    'Moving Statues': '活动雕像',
    'Statue Swarm': '雕像群',
    'The Smiling Statue': '微笑雕像',
    # Enemy ability / passive names
    'Filthy Bite': '污秽撕咬',
    'Royal Bite': '鼠王撕咬',
    'Juiced Up': '强化改造',
    'Healed by the Mad Scientist': '疯狂科学家的治疗',
    'Frost Lance': '冰霜之枪',
    'Ground Slam': '震地重击',
    'Spear Jab': '长矛突刺',
    'Club Smash': '木棒猛击',
    'Cleave': '顺劈斩',
    'Venom Bite': '毒牙撕咬',
    'Rusty Shiv': '生锈短刀',
    'Ticket Punch': '剪票夹击',
    'Doors Closing': '车门关闭',
    'Crushing Palm': '碾压掌',
    'Eye Beam': '眼部射线',
    # Intro dialogue choice branches
    "Isekai, quests, AND a cute Goddess? I don't care what I have to do: it's gonna be great no matter what!":
        '异世界、任务，还有个可爱的女神？要我干什么都无所谓：不管怎样都值了！',
    "I like the attitude, hopefully you'll be able to keep it till the end.":
        '我喜欢这股劲头，希望你能一直保持到最后。',
    "Let's talk about the payment first, I ain't doing anything for free.":
        '先谈谈报酬吧，我可不白干活。',
    "Favor you can spend on making yourself stronger. Also once we stabilize the timelines I'll let you pick whichever one you want: how about one where you're the richest person in the world?":
        '恩惠，拿去让自己变强。等时间线稳定下来，我还会让你挑一条自己喜欢的：比如世界首富那条怎么样？',
    "OK, now we're talking.": '行，这就有得聊了。',
    'Can I just lay down instead? Reincarnate me as a sloth or something.':
        '我能不能直接躺平？把我转生成树懒什么的就行。',
    "I wish, haven't had a real vacation since the dinosaurs: they were much easier to deal with compared to humans.":
        '我也想啊，自恐龙时代起我就没好好放过假：跟人类比起来，那会儿的日子可省心多了。',
    "Let's just get this over with and maybe we'll both get one.":
        '赶紧把这事了结吧，说不定咱俩都能放个假。',
    # Enemy tags (ENEMY_TAGS) and party aura names (auraName)
    'Vermin': '害兽',
    'Construct': '构装体',
    'Humanoid': '人形生物',
    'Greenskin': '绿皮',
    'Insect': '虫类',
    'Undead': '亡灵',
    'The Healer': '治疗者',
    'The Veteran': '老兵',
}

# 3) Re-chunk against fixed template
for f in glob.glob(os.path.join(CH, 'chunk_*.json')):
    os.remove(f)
subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'make_chunks.py')], check=True)

# 4) Emit zh chunks aligned with the new chunks
added = 0
for f in sorted(glob.glob(os.path.join(CH, 'chunk_*.json'))):
    arr = json.load(open(f, encoding='utf-8'))
    out = []
    for e in arr:
        p = tuple(e['path'])
        en = e['en']
        if p in existing:
            zh = existing[p]
        elif en in FIXES:
            zh = FIXES[en]
            added += 1
        else:
            zh = en  # ID / code references stay verbatim
        out.append({'path': e['path'], 'en': en, 'zh': zh})
    zf = os.path.join(CH, os.path.basename(f).replace('chunk_', 'zh_'))
    with open(zf, 'w', encoding='utf-8') as outf:
        json.dump(out, outf, ensure_ascii=False, indent=1)

print('newly translated entries:', added, 'total chunks:', len(glob.glob(os.path.join(CH, 'chunk_*.json'))))
