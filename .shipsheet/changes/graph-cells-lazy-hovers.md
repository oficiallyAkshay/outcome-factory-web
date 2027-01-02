---
kind: fix
title: The graph holds far fewer nodes
sentence: The window keeps about a third of the page nodes on the outcome, ticket and activity pages, so it stays smaller while open.
---
Every ticket cell of the graph carried its hover as a tree of about ten nodes, so the outcome, ticket and activity pages held about 33,000 elements on a 6,400-ticket board. The graph now draws each cell's hover as one text attribute, and the hover box is built from it when the pointer reaches the cell. The hover shows the same words, times and rotating steps. The heap script takes a `--hold=<page>` option to read a page kept open all the time.
