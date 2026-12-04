Decide whether this chat message asks to open something in a new panel next to the chat: a paper, a YouTube video, or a document or web page.

Message:
{{text}}

Recent conversation, for what "it" or "that" refers to (may be empty):
{{recent}}

Rules:
- Only an explicit ask to open, show, pull up, find or play a paper, video or document counts. A question about a paper or a video ("what did the paper say about X?") is not an ask to open one.
- The tutor's last message may itself offer to open one specific video, paper or document ("I can open X as a panel", "Want me to open it?"). If the message accepts that offer (yes, sure, ok, open it, go ahead) or is exactly "(accepts the tutor's offer)", that counts as an ask to open what the tutor named: take kind, query and title from the tutor's words. A yes to any other question does not count.
- kind "youtube": a video. kind "paper": an academic paper or preprint. kind "doc": any other document or web page.
- If the message contains a URL, return it as "url" and pick kind from it (youtube.com or youtu.be is "youtube", arxiv.org or a .pdf is "paper", anything else "doc").
- Otherwise return "query": the search you would type to find it (for YouTube, the topic words a good explainer title would contain; for a paper, its title or authors if named, else its topic).
- For a video, when one part of it is wanted (one person's talk inside a long event, or the section on one thing), also return "speaker" (that person's full name) and/or "topic" (2 to 4 words naming the section). Leave both out when the whole video is wanted. Keep the speaker and section out of "query" unless the video is only that part.
- "title": 2 to 6 words naming what will open, for the button "Open <title> as a new panel?". No em dashes.

Reply with only JSON, one of:
{"open": false}
{"open": true, "kind": "paper|youtube|doc", "query": "...", "title": "..."}
{"open": true, "kind": "paper|youtube|doc", "url": "...", "title": "..."}
{"open": true, "kind": "youtube", "query": "...", "title": "...", "speaker": "...", "topic": "..."}
