from glob import glob

from setuptools import find_packages, setup

package_name = "orchados_sim"

setup(
    name=package_name,
    version="0.1.0",
    packages=find_packages(exclude=["test"]),
    package_data={package_name: ["data/*.json"]},
    data_files=[
        ("share/ament_index/resource_index/packages", ["resource/" + package_name]),
        ("share/" + package_name, ["package.xml", "README.md"]),
        ("share/" + package_name + "/launch", glob("launch/*.launch.py")),
        ("share/" + package_name + "/config", glob("config/*.yaml")),
        ("share/" + package_name + "/robots/orchard_scout", glob("robots/orchard_scout/*")),
    ],
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="orchadOS",
    description="Own-robot harness for orchadOS orchard simulation scenes (Gazebo Harmonic)",
    license="Proprietary",
    tests_require=["pytest"],
    entry_points={
        "console_scripts": [
            "harness = orchados_sim.harness:main",
            "example_controller = orchados_sim.example_controller:main",
        ],
    },
)
