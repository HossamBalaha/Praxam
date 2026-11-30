# Makefile — an extensionless build script the viewer opens as text.
# Convention: camelCase variables, PascalCase targets.

buildDir := build

.PHONY: All Clean Check

All: $(buildDir)/Report.txt

$(buildDir)/Report.txt: Greet.py
	@mkdir -p $(buildDir)
	python Greet.py > $@

Check:
	python -m doctest Greet.py -v

Clean:
	rm -rf $(buildDir)
