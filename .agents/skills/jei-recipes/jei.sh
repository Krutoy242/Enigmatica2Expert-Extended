#!/bin/bash
[ $# = 2 ]||exit 1
case $1 in r|u);;*)exit 1;;esac
jq -r --arg q "$2" --arg m "$1" '
def f: [.items[]?|select(.stacks[0])|.stacks[0].name]|join("+");
(input_filename|split("/")|last|rtrimstr(".json"))as $c|.recipes[]|
select(any((if $m == "r" then .output else .input end).items[]?.stacks[]?; .name == $q))|
"\($c)\t\(.input|f)->\(.output|f)"' exports/recipes/*.json
