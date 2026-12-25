#!/bin/sh
# Sends the current commit to the trial version of the desktop application (branch essai). A commit of its own is needed: Vercel does not deploy again
# a commit it has already seen on another branch.
set -e
branch=$(git rev-parse --abbrev-ref HEAD)
trial=$(git commit-tree "HEAD^{tree}" -p HEAD -m "Trial of $branch, $(git rev-parse --short HEAD)")
git push --force origin "$trial:refs/heads/essai"
