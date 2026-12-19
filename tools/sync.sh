#!/bin/sh
# Copy the project (without scratch build output) to the shared project folder.
set -e
cd /home/user/bbb
tar --exclude=./build --exclude=./node_modules -cf - . | (cd /mnt/project-files/petfinder-entry/ && tar -xf -)
