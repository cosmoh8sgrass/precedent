"""The cut: which part of each recording is shown, how close, and what is said over it.

A clip's times are seconds in its log, or a mark from it such as 'saved+1'.
views     (time, centre x, centre y, zoom), the centre as a fraction of the page
captions  (time, text under the window)
cut       (from, to, speed)
say       the narration, also written out as subtitles
lead      seconds before it is spoken, when it has to land on something on screen
"""

SCENES = [
    {'card': 'problem', 'steps': 2, 'hold': 6.2, 'pace': 2.2,
     'say': 'Every team has settled something, and then argued about it again a year later.'},

    {'clip': 'ticket', 'cut': [(2.2, 10.7, 1.15)],
     'views': [(0, .5, .5, 1), ('comment-1.2', .3, .55, 1.6)],
     'captions': [('start', 'A closed ticket.'), ('comment', 'The decision is in the comments. Nobody will open this again.')],
     'say': "The decision is in Jira. It's in a comment, on a closed ticket, that nobody will open again."},

    {'card': 'agents', 'steps': 2, 'hold': 5.6, 'pace': 1.8,
     'say': 'And the agents now writing your tickets and your code never saw it.'},

    {'card': 'cover', 'steps': 2, 'hold': 5, 'pace': 1.6,
     'say': 'This is Precedent. It gives Jira a memory for decisions.'},

    {'clip': 'find', 'cut': [(2.2, 6.4, 1.4), (6.4, 9.6, 1), (9.6, 17.2, 1.35)],
     'views': [(0, .5, .5, 1.05), ('inbox', .5, .5, 1.22), ('scroll', .5, .56, 1.22)],
     'captions': [(0, 'Start where your decisions already are.'), ('look', 'Precedent reads the closed work in a space.'),
                  ('found+.6', 'Four decisions, found in four old tickets.')],
     'say': 'So start where your decisions already are. Point Precedent at a space, and it reads the closed work. Here it found four decisions, in four old tickets.'},

    {'clip': 'record', 'cut': [(4.6, 9.4, 2.2), (9.4, 16.2, 2.8), (16.2, 22.3, 2.3), (22.3, 23.9, .9)],
     'views': [(0, .5, .58, 1.2), ('scope+1', .4, .62, 1.4), ('terms-.4', .74, .66, 1.6), ('preview-.6', .77, .8, 1.7)],
     'captions': [(0, 'Confirm one: what was decided, and why.'), ('terms-.4', 'And the words that should raise a flag.')],
     'say': 'Confirm one. Say what was decided, and why, and which words should raise a flag.'},

    {'clip': 'save', 'cut': [(2.2, 5.6, 1.2), (5.6, 9.6, 2.2), ('saved-.2', 16, 1.3)],
     'views': [(0, .77, .62, 1.7), ('three+1', .45, .62, 1.2)],
     'captions': [(0, 'It already found three open work items that mention them.'), ('saved', 'Recorded, and all three are flagged for review.')],
     'say': 'It already found three open work items that mention them.'},

    {'clip': 'judge', 'cut': [(2.6, 7, 1.2), (7, 27.4, 7), (27.4, 31.3, 1.3)],
     'views': [(0, .4, .55, 1.25), ('asked+.8', .97, .42, 1.85)],
     'captions': [(0, 'A matching word is only a hint.'), ('asked+.8', 'The Precedent agent, in Rovo, reads each item against the decision.')],
     'say': 'A matching word is only a hint. So the Precedent agent, in Rovo, reads each item against the decision.'},

    {'clip': 'confirm', 'cut': [(2.2, 16.6, 1.5)],
     'views': [(0, .97, .42, 1.85), ('review-1', .97, .5, 1.85), ('confirmed+.9', .6, .5, 1.15)],
     'captions': [(0, 'Two really conflict. One is only a cache, so it complies.'), ('review-.6', 'Nothing is logged until a person confirms.')],
     'say': 'Two of them really conflict. One is only a cache, so it complies. And nothing is logged until a person confirms it.'},

    {'clip': 'names', 'cut': [(4.4, 13.8, 1.05)],
     'views': [(0, .3, .22, 1.35), ('open-.8', .82, .7, 1.75)],
     'captions': [(0, 'A new story. Nobody listed these words.'), ('reason+.3', 'A document database is a document store, so it is flagged.')],
     'say': "It also knows what things are. Nobody listed 'document database'. This new story was flagged anyway, seconds after it was written."},

    {'clip': 'teach', 'cut': [(23.8, 27.4, 1.2), (27.4, 43.5, 12), (43.5, 45.6, 1.2), (59.9, 61.2, 1.2), (61.2, 97.9, 24), (97.9, 101.5, 1.3), (101.5, 105.9, 1.5)],
     'views': [(0, .5, .5, 1.03), ('asked2', .97, .46, 1.7), ('yes-.6', .97, .68, 1.6)],
     'captions': [(0, 'No listed word gives this story away.'), (43.5, 'The agent sees the conflict anyway...'), ('offer-.6', '...and offers to learn the words it was missing.')],
     'lead': 1.4, 'say': 'And when no word gives it away, the agent still sees the conflict. Then it asks: should I learn these words, so the next one is caught?'},

    {'clip': 'taught', 'cut': [(58.7, 61.6, 1.1), (61.6, 67.8, 5), (67.8, 72.5, 1.1)],
     'views': [(0, .97, .46, 1.7)],
     'captions': [(0, 'Each phrase is tried on your real work first.'), (68.4, 'Learned.')],
     'say': 'Say yes, and each phrase is tried on your real work before it is added.'},

    {'clip': 'next', 'cut': [('title-.3', 'opened', 1), ('opened', 'reason-.2', 4), ('reason-.2', 'end-1', 1.25)],
     'views': [(0, .3, .22, 1.35), ('open-.4', .82, .74, 1.6)],
     'captions': [(0, 'The next story like it...'), ('reason', '...is flagged on its own.')],
     'lead': 1.2, 'say': 'The next story like it is flagged on its own.'},

    {'clip': 'after', 'cut': [(3.2, 12.8, 1.5)],
     'views': [(0, .5, .5, 1.05), ('scroll+.4', .37, .58, 1.7)],
     'captions': [(0, 'Each decision has a page...'), ('scroll+.6', '...that draws the work it governs.')],
     'say': 'And each decision draws the work it governs.'},

    {'clip': 'auto', 'cut': [(1.9, 9.8, 1.15), (9.8, 20.6, 6), (20.6, 23.6, 1.2)],
     'views': [(0, .85, .74, 1.55), ('move-.6', .8, .36, 1.4), ('moved+1.6', .3, .72, 1.45)],
     'captions': [(0, 'This story inherits a decision from its epic.'), ('move', 'Move the card...'), ('working', '...and the agent checks it by itself.')],
     'say': 'The agent also works by itself. This story inherits a decision from its epic. Move the card, and the agent checks it on the way.'},

    {'clip': 'session', 'cut': [(2.2, 10, 1.3), (10, 14, 5), (14, 17.6, 1.25)],
     'views': [(0, .3, .72, 1.45), ('open-.2', .36, .46, 1.22), ('confirmed+.8', .85, .74, 1.55)],
     'captions': [(0, 'The verdict waits for a person.'), ('confirmed+.8', 'Confirmed: this work conflicts.')],
     'lead': 2.4, 'say': 'Its verdict waits for a person. Confirm it, and the card says conflict.'},

    {'clip': 'blocked', 'cut': [(1.9, 11, 1.2)],
     'views': [(0, .8, .4, 1.4), ('refused-.2', .28, .74, 1.6), ('refused+3.4', .5, .6, 1.06)],
     'captions': [(0, 'Now try to start it.'), ('refused', 'Jira says no, and says why.')],
     'lead': 1.0, 'say': 'Now try to start it. Jira says no, and says why.'},

    {'clip': 'fix', 'cut': [(2, 13.2, 1.9), (13.2, 18.4, 2.2)],
     'views': [(0, .34, .34, 1.35), ('saved+.3', .55, .55, 1.08)],
     'captions': [(0, 'Two ways out: change the decision, or change the work.'), ('saved', 'This time, the work.')],
     'say': 'There are two ways out. Change the decision, or change the work.'},

    {'clip': 'recheck', 'cut': [(1.7, 5.2, 1.2), (5.2, 14.2, 5), (14.2, 17.2, 1.1)],
     'views': [(0, .85, .78, 1.4), ('asked+.6', .97, .48, 1.75)],
     'captions': [(0, 'The agent reads it again, as it is written now.'), ('verdict-.4', 'It complies.')],
     'lead': 3.0, 'say': 'The agent reads it again. Now it complies.'},

    {'clip': 'allowed', 'cut': [(1.7, 5, 1.3), (5, 8, 2.5), (8, 13, 1.2)],
     'views': [(0, .97, .48, 1.75), ('confirmed+.4', .62, .46, 1.22)],
     'captions': [(0, 'Confirm...'), ('confirmed+.6', '...and the work can start.')],
     'lead': 4.2, 'say': 'So the work can start.'},

    {'clip': 'inherit', 'cut': [(1.7, 4.4, 1.2), (4.4, 6.9, 4), (6.9, 14.2, 1.25)],
     'views': [(0, .55, .5, 1.05), ('opened+.4', .8, .66, 1.45)],
     'captions': [(0, 'Decisions follow the work through the Teamwork Graph.'), ('shown', 'From the epic above it, and from the item that blocks it.')],
     'say': 'Decisions follow the work through the Teamwork Graph: from the epic above it, and from the item that blocks it.'},

    {'clip': 'notes', 'cut': [(4.6, 13.2, 1.1), (13.2, 18.4, .95)],
     'views': [(0, .5, .74, 1.25), ('pasted+1', .5, .62, 1.25), ('record', .5, .5, 1.22)],
     'captions': [(0, 'Decided in a meeting? Paste the notes.'), ('pasted+.3', 'Two decisions, picked out of the conversation.'), ('opposite+.4', 'One says the opposite of a decision you already have.')],
     'say': 'Decisions get made in meetings, too. Paste the notes, and Precedent picks out what was decided. This one says the opposite of an earlier decision, so it tells you before you save.'},

    {'clip': 'plan', 'cut': [(4.2, 14.2, 1.2)],
     'views': [(0, .5, .5, 1.22)],
     'captions': [(0, 'Or ask before there is a ticket.'), ('typed-1', 'The answer is there while you type.')],
     'say': 'Or ask before there is a ticket. Describe the plan, and the answer is there while you type.'},

    {'card': 'coder', 'steps': 4, 'hold': 12.8, 'pace': 2.6,
     'captions': [(0, 'Coding agents ask before they write code.'), (5.3, 'Not one watched word matched.'), (7.9, 'It saw the conflict anyway, and stopped.')],
     'say': 'Coding agents ask the same question over MCP, before they write any code. Here, not one watched word matched. It saw the conflict anyway, and stopped.'},

    {'clip': 'search', 'cut': [(2.1, 8.6, 1.1), (8.6, 12.6, 5), (12.6, 16, 1.3)],
     'views': [(0, .42, .42, 1.2), ('more', .4, .52, 1.32), ('filter-.2', .5, .42, 1.12)],
     'captions': [(0, 'Every decision is written back to the graph.'), ('more', 'So Rovo answers from your decisions, and cites them.')],
     'say': 'Every decision is written back to the graph. So when anyone asks Rovo, it answers from your decisions, and cites them.'},

    {'clip': 'insights', 'cut': [(3.8, 8.8, 1.15), (8.8, 12.6, 2.4), (12.6, 15.7, 1.1)],
     'views': [(0, .5, .5, 1.22), ('pressure', .42, .6, 1.3), ('flags-1.2', .5, .56, 1.2)],
     'captions': [(0, 'See how often agents asked first...'), ('pressure', '...and which decisions new work keeps running into.')],
     'say': 'Leads see how often agents asked first, and which decisions new work keeps running into.'},

    {'clip': 'jql', 'cut': [(4.6, 8.6, 1.25)],
     'views': [(0, .33, .3, 1.55)],
     'captions': [(0, 'Or ask for them in any Jira filter.')]},

    {'card': 'end', 'steps': 3, 'hold': 8, 'pace': 1.6,
     'say': 'Precedent. Build with what your team already decided. The install link is below.'},
]
