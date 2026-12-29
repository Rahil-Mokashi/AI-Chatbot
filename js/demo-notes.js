/* Sample notes, written for this project. The robotics club and its open day are made up. */
(function (root) {
    "use strict";

    const DEMO_NOTES = [
        {
            title: "Operating systems",
            text: `# Deadlock

A deadlock is a set of processes that each wait for something another one in the set is holding, so none of them can move. Four conditions must hold at the same time: mutual exclusion, hold and wait, no preemption, and circular wait. Break any one of them and a deadlock cannot form.

The usual fix in practice is lock ordering. If every thread takes locks in the same fixed order, a circular wait is impossible.

# Paging

Paging splits a process's memory into fixed-size pages and physical memory into frames of the same size. The page table maps each page to a frame, so a process does not need one unbroken block of memory.

A page fault happens when a process touches a page that is not in physical memory. The operating system finds the page on disk, loads it into a free frame, updates the page table and restarts the instruction.

# CPU scheduling

Round robin gives each ready process a short time slice in turn. A very small time slice wastes time on context switches. A very large one makes round robin behave like first come, first served.

Shortest job first gives the lowest average waiting time when all jobs arrive together, but long jobs can starve if short ones keep arriving.
`
        },
        {
            title: "Database systems",
            text: `# Indexes

An index lets the database find rows without reading the whole table. Most relational databases use a B+ tree, which keeps keys sorted and stays shallow, so a lookup needs only a few disk reads.

Every index has a cost: each insert, update or delete must also change the index. Index the columns you filter and join on, not every column.

# Transactions

A transaction groups several changes so that they all happen or none do. The ACID properties are atomicity, consistency, isolation and durability.

Durability is usually provided by a write-ahead log. The change is written to the log and flushed to disk before the commit is confirmed, so it can be replayed after a crash.

# Normalisation

Normalisation removes repeated facts. In third normal form, every non-key column depends on the key, the whole key, and nothing but the key. Reports sometimes keep a repeated column on purpose, to avoid an expensive join.
`
        },
        {
            title: "Robotics club open day (fictional)",
            text: `# Plan

The open day is on Saturday 14 March in Hall B, from 10 am to 3 pm. Meera runs the line-follower demo and Kabir runs the robot arm.

# Budget

The approved budget is 18,500 rupees. Printing takes 3,200, spare motors take 6,000, and the rest is for snacks and prizes.

# Risks

- The robot arm trips the breaker if it shares a socket with the projector. Run a separate extension cable.
- Hall B has weak Wi-Fi, so the demo laptop needs the videos saved offline.
- If it rains, the line-follower track moves from the courtyard to the first-floor corridor.
`
        }
    ];

    const DEMO_QUESTIONS = [
        "What conditions cause a deadlock?",
        "What happens on a page fault?",
        "Why not index every column?",
        "What is the open day budget?"
    ];

    const api = { DEMO_NOTES, DEMO_QUESTIONS };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    else root.ChatMate = Object.assign(root.ChatMate || {}, api);
})(globalThis);
