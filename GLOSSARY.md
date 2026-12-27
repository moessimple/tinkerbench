# Glossary

The words tinkerbench uses for its own concepts, for people and agents alike. One or two sentences per term, no implementation details. How to extend it: [CONTRIBUTING.md](CONTRIBUTING.md#shared-knowledge).

**Target project**: A project linked in Herd that a **snippet** runs against. tinkerbench itself can be one.
_Avoid_: host, app

**Snippet**: A named piece of PHP that belongs to one **target project**. Saved snippets are the developer's own data.
_Avoid_: script, file

**Run**: One execution of a **snippet** in the runtime of its **target project**.
_Avoid_: execution, job

**Feed**: Everything a **run** touched, in the order it happened.
_Avoid_: log, console

**Feed item**: One entry in the **feed**, for example a dump, a query or an exception. On screen it is a **card**.
_Avoid_: event, message

**Watcher**: Listens for one kind of signal during a **run** and turns it into **feed items**. It can be switched on or off per **target project**.
_Avoid_: listener, collector

**Duplicate query**: The same SQL with the same values, run again within one **run**.
_Avoid_: N+1

**N+1 warning**: The same relation lazy-loaded at least twice within one **run**. A single lazy load is not one.
_Avoid_: duplicate query

**Boot time**: The part of a **run** before the **snippet** starts, while the **target project** starts up.

**Application time**: The part of a **run** from the start to the end of the **snippet**. It consists of query, HTTP and **code time**.

**Code time**: **Application time** that no query or HTTP request accounts for. Time that a switched-off **watcher** would have measured ends up here.
