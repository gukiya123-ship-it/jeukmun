#!/usr/bin/env python3
"""Build the 즉문즉설 catalog snapshot (metadata + official Libsyn audio URLs ONLY)
from 정토회's official public podcast RSS feed.

Zero audio is copied or re-hosted. Every `audio` URL is the publisher's own
enclosure URL (traffic.libsyn.com -> content.libsyn.com redirect).
"""
import sys, re, json, html, hashlib, collections
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from email.utils import parsedate_to_datetime

SRC = sys.argv[1] if len(sys.argv) > 1 else 'work/jeukmun/data/rss.xml'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'work/jeukmun/app/episodes.json'
FEED_URL = 'https://rss.libsyn.com/shows/34389/destinations/81802.xml'
KST = timezone(timedelta(hours=9))
ITUNES = 'http://www.itunes.com/dtds/podcast-1.0.dtd'

# ───────────────────────────── categories ─────────────────────────────
CATEGORIES = [
    {
        'id': 'mind', 'name': '마음·불안·자존감', 'short': '마음',
        'sub': '불안·우울·화·상처를 들여다보기',
        'color': '#e3a76f', 'icon': 'lotus', 'k': 1.7,
        'kw': [
            (r'불안', 4), (r'우울', 4), (r'자존감', 4), (r'자존심', 2.5), (r'열등감', 3.5), (r'자신감', 2.5),
            (r'분노', 3), (r'화가\s*(나|많|날|나서|난|난다|나요|났|나는)', 3), (r'화를\s*(내|참|못|잘|다스|없)', 3), (r'화\s*조절', 3), (r'짜증', 2),
            (r'미움|미워', 2), (r'트라우마', 4), (r'무기력', 4), (r'걱정', 2.4), (r'두려|무서움|무섭', 3), (r'공황', 4),
            (r'스트레스', 3), (r'상처', 1.6), (r'슬픔|슬프|슬퍼', 2), (r'후회', 2), (r'죄책감', 3), (r'자책|자기혐오|혐오감', 3),
            (r'강박', 3), (r'완벽(주의|하게|하려)', 2), (r'예민|민감', 2), (r'감정(을|이|조절|기복)', 2), (r'부정적', 2),
            (r'괴로', 1.2), (r'자살|죽고\s*싶', 3), (r'긴장', 3), (r'초조', 3), (r'조바심', 3), (r'불편한\s*마음', 2),
            (r'집착', 2), (r'인정욕구', 2), (r'자기비하|자기\s*비하', 3), (r'공허', 3), (r'의욕', 2.5), (r'무감각', 3),
            (r'눈물', 1.5), (r'위로', 1.5), (r'분별심', 2), (r'생각이\s*많', 2.5), (r'용기', 1.5), (r'자존', 2),
            (r'감정조절', 3), (r'감정\s*기복', 3), (r'억울', 2.5), (r'서운', 2.3), (r'답답', 1.5), (r'욱하', 3),
            (r'성격(을|이|때문|차이)', 1.8), (r'욕심', 1.8), (r'고집', 2), (r'반항', 2), (r'만족(을|이|못|스럽)', 2),
            (r'변했|변해|변하', 1.8), (r'전전긍긍', 3), (r'선택(이|을|장애|의)', 1.5), (r'기대\s*심리', 2.5), (r'잘나고\s*싶', 2.5),
            (r'썩\s*마음에\s*들지|마음에\s*들지', 2.5), (r'자괴감', 3), (r'수치심', 3), (r'부끄러', 2), (r'소심', 2.5),
            (r'눈물이|울고\s*싶|울었', 2.5), (r'멘붕', 2.5), (r'번아웃', 3), (r'감정\s*표현', 2), (r'자기\s*자신', 1.5), (r'화를\s*알아차|화\s*알아차', 3), (r'떨리고|떨림|목소리가', 2.5), (r'잡념|망상', 2.5), (r'담아두', 2.5), (r'고생', 1.5), (r'예전의\s*나', 2.5), (r'긍정(하는|적으로)', 1.8), (r'싫은\s*마음', 2), (r'위안', 1.5), (r'버려라|내려놓', 1.5), (r'잘하려는|잘\s*하려는', 2.5),
            (r'\bfear\b|\banxi|\bdepress', 3.5), (r'self[- ]?esteem', 3.5), (r'self[- ]?critic|self[- ]?hatred', 3.5),
            (r'confidence', 3), (r'worry|worries', 3), (r'emotion|greedy|anger', 2.5),
        ],
    },
    {
        'id': 'relation', 'name': '인간관계·소통', 'short': '관계',
        'sub': '친구·동료·갈등·오해를 풀어내기',
        'color': '#8fc3b4', 'icon': 'people', 'k': 1.9,
        'kw': [
            (r'친구', 4), (r'동료', 2.5), (r'동창', 2), (r'선배', 2), (r'후배', 2), (r'갈등', 3.2), (r'오해', 4),
            (r'거절', 4), (r'눈치', 3.5), (r'소통', 3.5), (r'대인관계', 5), (r'인간관계', 5), (r'사회성', 4), (r'사회생활', 1.5),
            (r'뒷담|뒤담', 4), (r'배신', 4), (r'상처\s*주는\s*말', 3), (r'사과', 2.5), (r'화해', 2.5), (r'(?<!선후)관계', 1.1),
            (r'이웃', 3), (r'모임', 2), (r'단체|조직생활', 1.5), (r'싫은\s*사람|밉', 3), (r'무시', 3), (r'존중', 2),
            (r'경계', 1.8), (r'거리두기', 3), (r'착한\s*사람', 2), (r'외로움|외롭|외톨이|은둔|고독', 4),
            (r'친해지|어울리|어울림', 3), (r'말투', 3), (r'배려', 3), (r'인정(을|받|욕구)', 2.5), (r'친절', 2), (r'무리에', 3),
            (r'가스라이팅', 4), (r'갑질', 3), (r'스토킹', 4), (r'소외', 3), (r'신뢰', 2), (r'상대방', 1),
            (r'다툼|다투|다퉈|싸움|싸워|싸우', 2.5), (r'부딪(히|쳐|침)', 2.5), (r'의견\s*충돌', 3), (r'말다툼', 3),
            (r'인간을\s*혐오', 4), (r'혼자\s*있', 2.5), (r'사람들\s*앞', 3), (r'대화(가|를|어려|를\s*나누)', 2.5),
            (r'인맥', 3), (r'표현(을|이)\s*잘', 2), (r'의사소통', 4), (r'대처', 1.5), (r'상처\s*받', 2), (r'말\s*한마디', 2),
            (r'리더십', 1.5), (r'제자|스승', 1.5), (r'말을\s*(줄|적게|천천히|아끼|잘)', 3), (r'경청|들어주', 3),
            (r'첫인상', 3), (r'학교\s*폭력|따돌림|왕따', 3.5), (r'이해하는\s*마음', 2.5), (r'토라', 2.5),
            (r'거짓말|속이는|속임', 2.5), (r'이용하는\s*사람|이용당', 3), (r'욕설|욕을', 2.5), (r'충고|직언|잔소리', 2),
            (r'친척', 2.5), (r'사람을\s*(진심|대하)', 2.5), (r'내성적|소극적', 2.5), (r'인간\s*관계', 5), (r'대인\s*기피', 4), (r'버거워', 2.5), (r'남자들이|여자들이', 2), (r'싫어해', 2.5), (r'인정하고\s*이해|이해하고\s*인정', 2.5), (r'말문|말을\s*못', 2.5),
            (r'colleague|friends?|relationship|social|conflict', 3), (r'people|neighbors', 2),
        ],
    },
    {
        'id': 'career', 'name': '진로·취업·미래', 'short': '진로',
        'sub': '취업·대학·꿈과 방향 찾기',
        'color': '#8fb3de', 'icon': 'compass', 'k': 2.1,
        'kw': [
            (r'취업', 5), (r'취직', 5), (r'진로', 5), (r'대학\s*(생|원|교|졸업|진학|입시)', 3.5), (r'대학원', 4),
            (r'이직', 4), (r'(?<!줄)입시', 3), (r'꿈(이|을|은|꾸)', 3), (r'목표', 3), (r'방황', 4), (r'적성', 4), (r'미래', 2.5),
            (r'스펙', 4), (r'인턴', 4), (r'유학', 4), (r'공무원|공기업', 4), (r'자격증', 3), (r'취준|취업준비', 5),
            (r'진학', 3), (r'전공', 3), (r'학점', 3), (r'휴학', 3), (r'졸업', 3), (r'청년', 1.8),
            (r'앞날|앞으로(의)?\s*(뭘|무엇|어떻게|뭐)', 2), (r'뭘\s*해야|무엇을\s*해야|뭐\s*할지|뭘\s*할지|무얼\s*할지', 3.5),
            (r'인생(의)?\s*목표|꿈을', 3), (r'창업', 3), (r'진로결정', 5), (r'진로고민', 5),
            (r'재취업', 4), (r'재수|삼수', 3), (r'학벌', 3), (r'하고\s*싶은\s*게\s*없|하고싶은게없|하고\s*싶은\s*일이\s*없', 4), (r'꿈이\s*없', 4),
            (r'멘토', 2), (r'연구(를|에|문화|원)', 2), (r'교수', 2), (r'영주권|이민', 1.5), (r'미래걱정', 3), (r'열정', 2),
            (r'뭐가\s*되고\s*싶|어떤\s*일을|무슨\s*일을', 3), (r'화가|배우(?![어는기자고지면])|작가|가수|선수|의사|변호사|블로거|유튜버|크리에이터|개발자|디자이너|요리사|교수|연구원|경찰|소방관|간호사|약사|회계사|세무사|통역사', 2.8),
            (r'되고\s*싶|되려고|되기\s*위해', 1.5), (r'직업(을|이|에|으로)', 3), (r'좋아하는\s*일', 3), (r'재능', 2.5), (r'시험(에|을)?\s*(떨어|합격)', 2),
            (r'대학교\s*4학년|대학\s*4학년|복학', 3.5), (r'장래|장래희망', 4), (r'의대|약대|법대|공대', 3), (r'과를|과가|과에\s*대한', 2.5), (r'뭘\s*좋아하는지|뭐를\s*좋아하는지|무엇을\s*좋아하는지', 3.5), (r'하고\s*싶은게\s*너무|하고싶은게\s*너무|하고\s*싶은\s*것이\s*너무', 3), (r'자립', 2), (r'운동(선수|을\s*다시)|펜싱', 2.5),
            (r'career|future|job\s*hunt|what should i do|my dream|my confidence', 3), (r'decision', 2),
        ],
    },
    {
        'id': 'work', 'name': '직장·돈·사업', 'short': '일·돈',
        'sub': '회사생활·경제·일의 의미',
        'color': '#d9b56c', 'icon': 'briefcase', 'k': 2.1,
        'kw': [
            (r'회사(생활|를|에|가|는|일|에서|분들)?', 3.5), (r'직장(생활|을|이|에|에서)?', 3.5), (r'상사', 4), (r'부하', 3),
            (r'부장|팀장|과장|사장', 3), (r'퇴사', 5), (r'사직|사표', 4), (r'해고|권고사직|정리해고|구조조정', 4),
            (r'경제', 2.5), (r'빚|빛이|대출', 3.5), (r'투자', 3), (r'사업', 4), (r'월급|연봉', 4), (r'승진', 4), (r'장사', 4),
            (r'돈(이|을|은|도|벌|없|많|때문|문제|을\s*벌|은\s*어)', 2.5), (r'돈\s*문제|벌이|수입', 4), (r'알바|아르바이트', 3),
            (r'계약직|비정규직', 4), (r'야근|업무|일이\s*(너무\s*)?힘|일을\s*(그만|계속)', 3), (r'실업|백수|구직', 3),
            (r'재테크|주식|코인', 4), (r'가난|생계', 4), (r'자영업|가게', 4), (r'동업|거래처|영업', 3),
            (r'직원|사원|인사|회식', 2), (r'노동|일터', 3), (r'워라밸|워킹맘', 2), (r'부자|재산|유산', 3), (r'급여|보너스', 3),
            (r'세금|보험|연금|월세|집값', 2), (r'일자리|구인', 3), (r'생활비', 3.5), (r'사기|사기당', 2.5), (r'회사\s*일', 3),
            (r'일하는\s*게|일을\s*못|일이\s*안', 2), (r'직업병', 3), (r'사장님', 3), (r'교사|교생|선생님|수업', 2.8),
            (r'부동산', 3), (r'돈을\s*(빌|못|안|갚)', 3.5), (r'빌려(주|줬|준)', 2.5), (r'농업|농사', 2.5), (r'월급날|최저임금', 3),
            (r'경력|연차|신입|인수인계', 2.5), (r'사내|회사원|직장인', 3.5), (r'손익|수입\s*구조|부익부', 2.5), (r'리더(십)?', 2),
            (r'work\s*place|money|salary|business|financ|job', 3), (r'pharmacist', 2), (r'privileged', 2),
        ],
    },
    {
        'id': 'love', 'name': '연애·결혼·부부', 'short': '사랑',
        'sub': '연애·결혼·배우자와의 관계',
        'color': '#e59aa3', 'icon': 'heart', 'k': 0.84,
        'kw': [
            (r'연애', 5), (r'이별|헤어|차였|차여|차이고|차버', 3.5), (r'결혼\s*(생활|을|은|이|하|할|해|정보|준비|날|식|약|고민|상대)?', 3.5),
            (r'배우자', 5), (r'남편', 5), (r'아내', 5), (r'와이프|신랑', 4), (r'시댁', 5), (r'시어머니', 4), (r'시부모', 4),
            (r'처가', 3.5), (r'장인|장모', 3.5), (r'고부', 4), (r'남자친구|여자친구|남친|여친', 5), (r'썸|짝사랑', 4),
            (r'소개팅|미팅', 3), (r'부부', 5), (r'재혼', 4), (r'이혼', 5), (r'별거|졸혼', 3.5), (r'혼인|결혼식|약혼', 3),
            (r'임신|출산', 2.5), (r'연인|애인', 4), (r'장가|시집', 3), (r'바람(을|이|피|핀|나)', 3.5), (r'불륜', 4),
            (r'독신|비혼', 3), (r'맞선', 3), (r'남녀\s*(관계|갈등)', 4), (r'연애\s*(고민|상담)', 5), (r'부부\s*(갈등|관계)', 5),
            (r'데이트', 3), (r'고백', 2.5), (r'질투', 3), (r'결혼정보', 3), (r'상견례', 3), (r'신혼', 3), (r'이성\s*관계', 3),
            (r'남편과의|아내와의|남편이|아내가', 5), (r'사랑(을|이|은|하)', 1.5), (r'인연(을|이)\s*(만나|닿|찾)', 3),
            (r'여자(에게|한테|를)\s*(차|좋아)', 3), (r'다른\s*여자|다른\s*남자', 3.5), (r'성적\s*취향', 3), (r'이루어질\s*수\s*없는\s*사랑', 4),
            (r'결혼할\s*사람|결혼\s*상대', 4), (r'마누라|아내\s*잔소리', 4), (r'이성\s*친구', 3), (r'짝을\s*찾|짝이\s*없|남자를\s*만나|여자를\s*만나|연애를\s*못', 3.5), (r'남자\s*만나는|인연이\s*없', 3.5),
            (r'marriage|husband|wife|boyfriend|girlfriend|divorc|love|date', 3.5), (r'daughter is just like my husband', 4),
        ],
    },
    {
        'id': 'family', 'name': '가족·부모·자녀', 'short': '가족',
        'sub': '부모·자녀·형제와의 삶',
        'color': '#c7a6dd', 'icon': 'family', 'k': 0.8,
        'kw': [
            (r'부모님?', 4), (r'엄마|어머니|어머님', 3.5), (r'아빠|아버지|아버님', 3.5), (r'친정', 4), (r'자녀', 5), (r'아들', 3.4), (r'딸', 3.4),
            (r'육아|양육', 5), (r'아이(를|가|들|를\s*낳| 낳| 키)', 2), (r'형제|자매|언니|오빠|누나|동생', 2.6), (r'(?<!석)가정', 2.8),
            (r'독립', 2.5), (r'효도|효자|효녀', 4), (r'손주', 4), (r'조부모|할머니|할아버지', 4), (r'입양', 4),
            (r'키우(는|는데|기)|애\s*키우|아이\s*키우', 3), (r'(?<!석)가족', 3.6), (r'집안', 3), (r'제사|명절', 3),
            (r'자식', 3.5), (r'사위|며느리', 4), (r'양가', 3), (r'한부모', 3), (r'노부모', 3.5), (r'돌봄', 2.5),
            (r'고모|이모|삼촌|외삼촌', 3), (r'부모\s*님', 4), (r'엄마\s*아빠|아빠\s*엄마', 4),
            (r'가족관계|가족갈등', 4), (r'아버지의|어머니의|엄마의', 3.2), (r'아들의|딸의|자녀의', 3), (r'어린이|초등학생|중학생|고등학생|청소년', 2),
            (r'이혼\s*가정|재혼\s*가정', 3.5), (r'명절\s*스트레스', 3), (r'형\s|형이|형을|형과', 1.8), (r'아이\s*교육|자녀\s*교육', 4), (r'아이의|아이가|아이를|아이와', 2.5), (r'분가|가출', 2.5), (r'아이에게', 2.5),
            (r'parents|mother|father|my daughter|my son|family|child', 3),
        ],
    },
    {
        'id': 'study', 'name': '공부·습관·집중', 'short': '공부',
        'sub': '공부·습관·시간과의 싸움',
        'color': '#9fbf8a', 'icon': 'book', 'k': 3.15,
        'kw': [
            (r'공부', 5), (r'시험', 3.5), (r'수험|수능|편입|고시', 4), (r'게으름|게을러|귀찮', 4), (r'중독', 4),
            (r'시간\s*관리', 4), (r'습관', 3.5), (r'집중(이|을|력|하|이\s*안|이\s*잘)', 3.5), (r'공부법|학습', 4),
            (r'숙제|과제|레포트|논문', 3), (r'휴대폰|스마트폰|핸드폰|유튜브|SNS', 3), (r'담배|술|도박|오락|게임', 2),
            (r'미라클모닝', 3), (r'몰입', 3), (r'기억|암기', 2), (r'영어|수학|국어|과학', 1.8),
            (r'학원|과외|인강', 2), (r'책\s*읽|독서', 2), (r'루틴|생활\s*패턴|불규칙', 3), (r'늦잠', 3),
            (r'미루|실천(을|이|으로|을\s*잘|이\s*안)|실행(이|으로|을|이\s*안)', 2.5), (r'계획(을|대로|이)', 2), (r'절제', 3),
            (r'알코올|알콜|음주|과음', 2), (r'금연', 2.5), (r'시간(이|을)\s*(없|아까|효율)', 2), (r'집중력', 4),
            (r'머리(가|로)\s*(안|굳)', 2.5), (r'정리\s*정돈|정돈|치우기|어지럽', 2.5), (r'작심|오래\s*못\s*가|오래\s*못\s*갑', 3),
            (r'의지(가|를)', 2.5), (r'배워야|배우(는|기|고)', 2.2), (r'공부가|공부를|공부는|공부에', 4), (r'시험관', 0.1), (r'강의|수업(을)?\s*듣|귀에\s*(잘\s*)?안', 2.2), (r'쓰고\s*싶|글을\s*쓰', 2),
            (r'discipline|study|focus|procrastinat|habit|learn|decision', 3),
        ],
    },
    {
        'id': 'health', 'name': '건강·질병·죽음', 'short': '건강',
        'sub': '몸과 마음의 병, 그리고 이별',
        'color': '#7fb8c9', 'icon': 'pulse', 'k': 3.0,
        'kw': [
            (r'건강', 3.8), (r'질병|병(이|을|원|원이|원으로|환)', 3.5), (r'노화|늙|노인|노년|노후', 3.5), (r'상실', 4),
            (r'죽음|죽게|죽었|돌아가시|사망|임종|세상\s*떠나', 5), (r'장애|장애인', 5), (r'암\b|암이|암을|암에|암\s*진단|투병|항암', 5),
            (r'수술', 4), (r'치료', 3.2), (r'입원|병원', 3.5), (r'통증|아프|아파|아픔|아팠', 2.5), (r'다이어트|체중|비만|살이\s*(빠|찌)|살\s*빼', 3),
            (r'수면|불면|잠을?\s*(못|안)', 3.2), (r'사별', 4), (r'치매|요양', 4), (r'정신과|약물|정신\s*질환', 3),
            (r'반려(견|묘|동물|지)', 3), (r'장기|시한부|중환자', 4), (r'건강검진', 3), (r'흡연|과음', 2),
            (r'몸이\s*(아|안|계속)', 3), (r'피로|만성', 2.5), (r'간병', 4), (r'조현병', 5),
            (r'ADHD|자폐|발달장애|뇌출혈|뇌경색|중풍|당뇨|고혈압|심장|신장|혈액|갑상선|허리|디스크|관절|척추', 4),
            (r'수면제', 3), (r'재활', 3), (r'교통사고|사고로', 2.5), (r'완치|재발|전이', 4), (r'병간호', 4), (r'노환', 4),
            (r'상을\s*당|떠나보내|극단적\s*선택', 4), (r'수술비|병원비', 3), (r'아픈\s*(아이|아들|딸|엄마|아빠|몸)', 3),
            (r'병가', 2.5), (r'우울증|공황|불안증', 1.2), (r'약을|복용', 2.5), (r'살이\s*안\s*(빠|찌)|살\s*빠지|살이\s*(빠|찌)', 3), (r'운동(을|도|이|은|하고)', 2.2), (r'수명', 2.5), (r'노인|70살|80살|환갑|칠순', 2.5),
            (r'death|dying|illness|cancer|died|disease|health|disabilit|sick|after people die|past life', 3),
        ],
    },
    {
        'id': 'life', 'name': '삶·수행·사회', 'short': '삶',
        'sub': '수행·행복·철학과 세상 보기',
        'color': '#b0b6d9', 'icon': 'sunlife', 'k': 0.42,
        'kw': [
            (r'수행', 5), (r'행복', 2.8), (r'철학', 4), (r'종교', 3), (r'봉사', 3.5), (r'사회(적|를|가|에|문제|의)?', 2.2),
            (r'깨달음|깨닫|깨어', 4), (r'알아차림', 4), (r'불교|부처|법문|불법|불상|사찰|염주|보살', 3), (r'명상|108배|기도|염불|좌선|선방|백일\s*출가|출가', 3.5),
            (r'\d+배\s*절|절을?\s*\d+\s*배|절\s*\d+\s*배', 4), (r'인생', 2.2), (r'살아가|사는\s*게|삶', 2.2), (r'정치|정부|국가|정책', 3.2),
            (r'환경|기후|생태|미세먼지', 3.8), (r'세상|세계\s*평화|평화', 2.5), (r'자비|업\b|인과|윤회|열반|해탈|무상|연기법|인연과보', 3),
            (r'가치관|삶의\s*의미|의미\s*있|왜\s*사는', 3.5), (r'이타|베풀|나눔|선행|적선', 3), (r'공동체', 3), (r'인류|인간의\s*(삶|존재|본질|능력)', 3),
            (r'고통', 2), (r'자유', 2), (r'용서', 2.5), (r'기부|후원', 2.5), (r'위기|전쟁|재난|코로나', 2.5),
            (r'정의|불의|차별|인권|지역\s*감정|낙태', 3.2), (r'사후세계|환생|극락|영가|천도재|빙의', 3.5),
            (r'우주|양자|과학기술|기술발전|AI\b|인공지능|외계', 2.5), (r'윤리|선과\s*악|선의의\s*거짓말|정체성', 3), (r'역사|시대|운동의\s*정신|삼일절|3\.1|1운동|독립', 2.5),
            (r'사주|운세|점집|부적|삼재|궁합|팔자|묘\s*관리|화장', 2.8), (r'스님(의|은|이)?\s*(가치관|삶|말씀)', 2), (r'가치\s*있는|보람', 2),
            (r'마음공부', 3), (r'분별력', 2.5), (r'참회|업장|회개', 3.5), (r'계율|오신채|발우|수처작주|공\s*\(|허무|삼법인|사성제|팔정도|아상|고집멸도|무유정법|경전|라훌라|진리|통찰|지혜', 3.3),
            (r'선(을|과|이)\s|착하게\s*살|좋은\s*일|감사한\s*마음|마음의\s*양식|우연과\s*필연|자연스러운|인성\s*교육|교육과\s*문화|한국\s*교육', 2),
            (r'통일|북한|남한', 3.5), (r'교회|성당|신앙|믿음', 2.5), (r'모든\s*생명|생명이|동물', 2.2), (r'운명|운이\s*좋은', 2), (r'사람은\s*무엇', 2), (r'이름을\s*바꾸|개명', 2.5), (r'군대|군입대|입대', 2.5), (r'(미국|한국|어디)을?\s*선택|어디에서\s*살아야|어디서\s*살아야', 2.5),
            (r'한\s*중생|법륜스님처럼|스님처럼', 2.5), (r'시대적\s*세뇌|열사|신념', 2.5), (r'도와야\s*하나요|남을\s*왜\s*도와', 3), (r'봉사|자원활동', 3.5),
            (r'awakening|world peace|nirvana|happiness|buddh|society|medit|religion|spiritual|enlightenment|letting go|forgiveness|greedy|good choice|bad things', 2.8),
        ],
    },
]

# Monthly compilations, full lectures & notices (no single topic)
MIX_RX = re.compile(r'모아듣기|몰아듣기|풀영상|강연|특강|세계\s*100강|월분\s*(모아|몰아)|모아\s*듣기|특집|모음\s*1편|북콘서트|토크콘서트|방송\s*출연|\[공지\]|결방\s*안내|이벤트|리뷰를\s*남겨|소감을|팟빵|성탄절\s*교회|봉축\s*행사|백일\s*출가|다운로드\s*이벤트')
CATEGORIES.append({
    'id': 'mix', 'name': '모아듣기·강연', 'short': '모아듣기',
    'sub': '월별 모음·현장 강연·공지',
    'color': '#c9b08a', 'icon': 'mic', 'k': 1,
    'kw': [(r'모아듣기|몰아듣기|풀영상|강연|특강|세계\s*100강|토크콘서트|북콘서트', 1)],
})

# ───────────────────────────── topics (세부 주제) ─────────────────────────────
TOPICS = [
    ('anxiety', '불안', r'불안|공황|초조|두려|무서|걱정'),
    ('depress', '우울·무기력', r'우울|무기력|권태|의욕|번아웃|허무'),
    ('esteem', '자존감', r'자존|열등감|자기비하|자신감|자괴감|수치심'),
    ('anger', '화·분노', r'분노|화가\s*나|화를|짜증|욱하|미움|미워'),
    ('trauma', '트라우마·상처', r'트라우마|상처'),
    ('relate', '인간관계', r'인간관계|대인관계|친구|동료|소통|오해|갈등|사회성'),
    ('nunchi', '눈치·거절', r'눈치|거절|거리두기|경계|배려'),
    ('alone', '외로움·은둔', r'외로|외톨이|은둔|고독|혼자\s*있'),
    ('love', '연애', r'연애|남자친구|여자친구|남친|여친|짝사랑|이별|썸|소개팅|차였'),
    ('marriage', '결혼·부부', r'결혼|남편|아내|부부|시댁|시어머니|처가|이혼|재혼|연인'),
    ('parents', '부모', r'부모|엄마|아빠|어머니|아버지|친정|효도|할머니|할아버지'),
    ('children', '자녀·육아', r'자녀|아들|딸|육아|양육|자식|손주|키우'),
    ('career', '진로·취업', r'취업|취직|진로|이직|적성|꿈|목표|전공|대학|공무원|진학'),
    ('office', '직장생활', r'회사|직장|상사|퇴사|승진|야근|업무|부장|팀장|교사'),
    ('money', '돈·경제', r'돈|빚|대출|월급|연봉|경제|투자|재테크|가난|생계|수입'),
    ('biz', '사업', r'사업|장사|창업|가게|자영업|동업|거래처'),
    ('study', '공부·시험', r'공부|시험|수능|편입|고시|학습|과제|숙제'),
    ('habit', '습관·중독', r'습관|게으름|중독|절제|루틴|미루|도박|담배|음주|알코올'),
    ('body', '건강', r'건강|질병|병원|수술|치료|암\b|투병|통증|다이어트|수면|불면'),
    ('loss', '죽음·상실', r'죽음|사망|임종|상실|사별|돌아가시|떠나보내|극단적'),
    ('practice', '수행·명상', r'수행|명상|108배|기도|염불|알아차림|깨달음|참회|절을?\s*\d|배\s*절'),
    ('buddhism', '불교·철학', r'불교|부처|법문|윤회|인과|연기법|열반|해탈|철학|경전|업장'),
    ('happy', '행복·삶', r'행복|삶|인생|가치관|의미\s*있|자유|용서'),
    ('society', '사회·세상', r'사회|정치|환경|평화|차별|인권|전쟁|정의|통일|기후'),
]

# ───────────────────────────── text helpers ─────────────────────────────
TAG_NOISE = {
    '법륜스님', '즉문즉설', '법륜스님즉문즉설', '행복학교', '희망세상', '희망세상만들기', '정토회', '풀영상',
    '법륜', '스님', '불편함', '하고', '마음의', '법륜스님법문', '정토불교대학',
}
HEX_RE = re.compile(r'^[0-9a-fA-F]{3,6};?$')
GENERIC_TITLES = ('법륜스님의 즉문즉설', '즉문즉설', '법륜스님의즉문즉설', '법륜스님 법문', '')

def strip_html(d):
    d = d or ''
    d = re.sub(r'<br\s*/?>', '\n', d)
    d = re.sub(r'</p\s*>', '\n', d)
    d = re.sub(r'<[^>]+>', ' ', d)
    return html.unescape(d)

def clean_space(s):
    s = (s or '').replace('\u00a0', ' ').replace('\u200b', '')
    s = re.sub(r'\s+', ' ', s)
    return s.strip()

def extract_tags(raw_desc):
    plain = strip_html(raw_desc)
    tags = []
    for line in plain.split('\n')[:4]:
        if '#' not in line:
            continue
        parts = [p.strip() for p in line.split('#')][1:]
        for p in parts:
            p = re.split(r'https?://', p)[0].strip().strip(' .,;:!?·')
            if not p or len(p) > 24:
                continue
            if HEX_RE.match(p) or p in TAG_NOISE:
                continue
            if p.endswith('하고') or p.endswith('의') or len(p) < 2:
                continue
            if p not in tags:
                tags.append(p)
    return tags

def extract_body(raw_desc):
    plain = strip_html(raw_desc)
    lines = [clean_space(x) for x in plain.split('\n')]
    lines = [x for x in lines if x]
    out = []
    for x in lines:
        x = re.sub(r'#[^#]+', ' ', x) if x.lstrip().startswith('#') else x
        x = re.sub(r'https?://\S+', ' ', x)
        x = re.sub(r'(행복학교|정토불교대학|정토회|희망세상만들기|희망세상|정토트위터\s*@\w*|@jungto|법륜스님의 즉문즉설)', ' ', x, flags=re.IGNORECASE)
        x = clean_space(x)
        if len(x) >= 2:
            out.append(x)
    return clean_space(' '.join(out))

EP_RE = re.compile(r'^\s*[재제]?\s*(\d{1,5})\s*(?:회|화)?\s*(?:[제재]\s*\d{1,5}\s*(?:회|화)[뢰]?)?\s*')

def parse_title(raw):
    t = clean_space(raw)
    m = EP_RE.match(t)
    n = int(m.group(1)) if m else None
    if n is not None and n > 3000:
        n = None
    rest = t[m.end():].strip(' -–—:·') if (m and n is not None) else t
    # duplicated prefix "제1781뢰제1781회 ..."
    rest = re.sub(r'^[제재]\s*\d{1,5}\s*(?:회|화)\s*', '', rest).strip()
    if not rest:
        rest = t
    return t, n, rest

def parse_duration(s):
    s = (s or '').strip()
    if not s:
        return None
    if s.isdigit():
        return int(s)
    parts = s.split(':')
    try:
        parts = [int(float(x)) for x in parts]
    except ValueError:
        return None
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return None

CAT_RX = [(c['id'], c['k'], [(re.compile(p, re.IGNORECASE), w) for p, w in c['kw']]) for c in CATEGORIES]
CAT_ORDER = [c['id'] for c in CATEGORIES]
TOPIC_RX = [(tid, label, re.compile(p, re.IGNORECASE)) for tid, label, p in TOPICS]

def classify(title_text, tags_text, body, title_only, force_mix=False):
    if force_mix or MIX_RX.search(title_only):
        return 'mix', {c['id']: (100.0 if c['id'] == 'mix' else 0.0) for c in CATEGORIES}
    scores = {}
    for cid, k, rx in CAT_RX:
        s = 0.0
        for pat, w in rx:
            if pat.search(title_text):
                s += w * 1.6
            if pat.search(tags_text):
                s += w * 1.4
            if body and pat.search(body):
                s += w * 0.55
        scores[cid] = s * k
    best = max(CAT_ORDER, key=lambda c: (scores[c], -CAT_ORDER.index(c)))
    if scores[best] <= 0:
        best = 'life'
    return best, scores

def match_topics(title_text, body):
    text = title_text + ' ' + body
    return [tid for tid, label, rx in TOPIC_RX if rx.search(text)]

def main():
    tree = ET.parse(SRC)
    ch = tree.getroot().find('channel')
    items = ch.findall('item')
    eps = []
    for it in items:
        raw_title = it.findtext('title') or it.findtext(f'{{{ITUNES}}}title') or ''
        t, n, rest = parse_title(raw_title)
        raw_desc = it.findtext('description') or it.findtext('{http://purl.org/rss/1.0/modules/content/}encoded') or ''
        tags = extract_tags(raw_desc)
        body = extract_body(raw_desc)
        q = rest
        # Generic old titles: the real question lives in the description (first line)
        if rest in GENERIC_TITLES and body:
            first = body.split(' ')[0:0]
            q = body[:60].strip()
            # find sentence boundary
            m = re.search(r'[.?!]\s', body)
            if m and m.start() < 60:
                q = body[:m.start() + 1].strip()
        b0 = clean_space(rest)
        if b0 and body.startswith(b0):
            body = body[len(b0):].strip(' .:')
        elif q and body.startswith(q):
            body = body[len(q):].strip(' .:')
        sum_text = body[:220]
        if len(body) > 220:
            sum_text = sum_text[:217].rstrip() + '…'
        pub = it.findtext('pubDate')
        try:
            dt = parsedate_to_datetime(pub).astimezone(KST)
        except Exception:
            dt = datetime(2011, 1, 1, tzinfo=KST)
        dur = parse_duration(it.findtext(f'{{{ITUNES}}}duration'))
        enc = it.find('enclosure')
        audio = enc.get('url') if enc is not None else ''
        size = int(enc.get('length') or 0) if enc is not None else 0
        guid = (it.findtext('guid') or '').strip()
        link = (it.findtext('link') or '').strip()
        artwork = ''
        img = it.find(f'{{{ITUNES}}}image')
        if img is not None:
            artwork = img.get('href') or (img.text or '').strip()
        title_text = (q + ' ' + ' '.join(tags) + ' ' + t)
        tags_text = ' '.join('#' + x for x in tags)
        cat, scores = classify(title_text, tags_text, body[:800], title_only=q + ' ' + t)
        topics = match_topics(q + ' ' + t + ' ' + tags_text, body[:500])
        e = {
            'id': hashlib.md5(((guid or '') + '|' + audio + '|' + t).encode('utf-8')).hexdigest()[:10],
            'n': n, 't': t, 'q': q, 'date': dt.strftime('%Y-%m-%d'), 'ts': int(dt.timestamp()),
            'dur': dur, 'size': size, 'audio': audio, 'cat': cat, 'tags': tags, 'topics': topics,
            'sum': sum_text, 'link': link,
        }
        if artwork:
            e['art'] = artwork
        eps.append(e)
    eps.sort(key=lambda e: (-e['ts'], -(e['n'] or 0)))
    counts = collections.Counter(e['cat'] for e in eps)
    # topic counts
    tcounts = collections.Counter()
    for e in eps:
        for t in e['topics']:
            tcounts[t] += 1
    cats_out = []
    for c in CATEGORIES:
        cats_out.append({
            'id': c['id'], 'name': c['name'], 'short': c['short'], 'sub': c['sub'],
            'color': c['color'], 'icon': c['icon'], 'count': counts.get(c['id'], 0),
        })
    topics_out = [{'id': tid, 'name': label, 'count': tcounts.get(tid, 0)} for tid, label, _ in TOPICS]
    topics_out.sort(key=lambda x: -x['count'])
    meta = {
        'generatedAt': datetime.now(KST).strftime('%Y-%m-%dT%H:%M:%S+09:00'),
        'total': len(eps),
        'latestDate': eps[0]['date'] if eps else None,
        'latestTitle': eps[0]['q'] if eps else None,
        'feedUrl': FEED_URL,
        'feedTitle': clean_space(ch.findtext('title') or '법륜스님의 즉문즉설'),
        'author': 'JUNGTO (정토회)',
        'copyright': clean_space(ch.findtext('copyright') or '법륜스님의 즉문즉설'),
        'homepage': 'https://www.jungto.org',
        'artwork': 'https://static.libsyn.com/p/assets/8/d/f/f/8dff55a90fd8f635/pomnyun_profile.jpg',
        'youtube1': 'https://www.youtube.com/@법륜스님의희망세상만들기',
        'youtube2': 'https://www.youtube.com/c/JungtoOrg',
        'categories': cats_out,
        'topics': topics_out,
    }
    # 바뀐 회차가 없으면 generatedAt을 유지해 불필요한 일일 커밋을 만들지 않는다
    try:
        import os
        if os.path.exists(OUT):
            old = json.load(open(OUT, encoding='utf-8'))
            if old.get('episodes') == eps and old.get('meta', {}).get('generatedAt'):
                meta['generatedAt'] = old['meta']['generatedAt']
    except Exception:
        pass
    out = {'meta': meta, 'episodes': eps}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('TOTAL', len(eps), 'OUT', OUT)
    for c in cats_out:
        print(f"  {c['id']:9s} {c['name']:14s} {c['count']:5d}")
    print('topics:', ', '.join(f"{x['name']} {x['count']}" for x in topics_out))
    if '--debug' in sys.argv:
        for c in CATEGORIES:
            arr = [e for e in eps if e['cat'] == c['id']]
            print('\n==', c['id'], len(arr))
            for e in arr[:10]:
                print('  ', e['n'], e['q'][:56], '|', ','.join(e['tags'])[:50], '|', ','.join(e['topics'])[:30])
        miss = [e for e in eps if not e['topics']]
        print('\nNO TOPIC', len(miss), [e['q'][:25] for e in miss[:25]])

if __name__ == '__main__':
    main()
